import {
  DEFAULT_MAX_FETCH_RESPONSE_BYTES,
  MAX_MAX_FETCH_RESPONSE_BYTES,
  MIN_MAX_FETCH_RESPONSE_BYTES,
} from "@glyphide/network-policy/constants";
import type { HeaderPair } from "@glyphide/network-policy/policy";
import {
  assertFetchResponseUrlAllowed,
  assertFetchUrlAllowed,
  cancelStreamSafely,
  FetchPolicyError,
  readBoundedResponseBody,
  sanitizeRequestHeaders,
  sanitizeResponseHeaders,
} from "@glyphide/network-policy/policy";
import {
  DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
  EngineMethod,
  MAX_OUTPUT_MEMORY_BYTES,
  RpcErrorCode,
} from "@glyphide/rpc-protocol/constants";
import { isHostToEngineRequest } from "@glyphide/rpc-protocol/guards";
import type { OutputPrimitiveValue } from "@glyphide/rpc-protocol/output-batch";
import { OutputBatchWriter } from "@glyphide/rpc-protocol/output-batch";
import type {
  EngineInitParams,
  EngineRunParams,
  JsonRpcFailResponse,
  JsonRpcId,
  JsonRpcMessage,
  JsonRpcOkResponse,
} from "@glyphide/rpc-protocol/types";
import RELEASE_SYNC from "@jitl/quickjs-wasmfile-release-sync";
import type {
  EmscriptenModuleLoader,
  QuickJSContext,
  QuickJSDeferredPromise,
  QuickJSEmscriptenModule,
  QuickJSHandle,
  QuickJSRuntime,
  QuickJSSyncVariant,
  QuickJSWASMModule,
} from "quickjs-emscripten-core";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";
import { consoleAstSource } from "./console-ast-builder.ts";
import type { QuickJSEngineConfig } from "./types.ts";
import {
  DEFAULT_MAX_TIMERS,
  defaultCapabilities,
  MAX_MAX_TIMERS,
  MIN_MAX_TIMERS,
} from "./types.ts";
import {
  readGuestArrayBufferCopy,
  registerUtilityHostBridges,
  toExactArrayBuffer,
} from "./utility-host-bridges.ts";
import { buildWebApisPreludeSource } from "./web-apis-prelude.ts";

const BATCH_FLUSH_BYTE_THRESHOLD = 64 * 1024;
const BATCH_FLUSH_INTERVAL_MS = 16;
const BATCH_CLOCK_CHECK_STRIDE = 32;
const MIN_CLAMPED_TIMER_DELAY_MS = 4;
const MAX_UNCLAMPED_NESTING_DEPTH = 5;
const MAX_HOST_TIMER_DELAY_MS = 2_147_483_647;

type ResolvedQuickJSConfig = Required<
  Omit<QuickJSEngineConfig, "allowPrivateNetwork">
>;

interface ActiveTimerEntry {
  callbackHandle: QuickJSHandle;
  generation: number;
  hostTimerId: ReturnType<typeof setTimeout> | null;
  id: number;
  isCleared: boolean;
  isExecuting: boolean;
  isInterval: boolean;
  isReferenced: boolean;
  nestingLevel: number;
}

interface ActiveFetchEntry {
  controller: AbortController;
  deferred: QuickJSDeferredPromise;
  generation: number;
  isSettled: boolean;
  requestId: number;
}

interface HostFetchRequest {
  body?: BodyInit;
  headers: HeaderPair[];
  method: string;
  url: string;
}

type FetchSettlementOutcome =
  | {
      bodyBytes: Uint8Array;
      headers: HeaderPair[];
      ok: true;
      redirected: boolean;
      status: number;
      statusText: string;
      type: string;
      url: string;
    }
  | {
      errorKind: "AbortError" | "Error" | "TypeError";
      message: string;
      ok: false;
    };

function parseHeadersJson(headersJson: string): HeaderPair[] {
  const parsed: unknown = JSON.parse(headersJson);
  if (!Array.isArray(parsed)) {
    return [];
  }
  const entries: HeaderPair[] = [];
  for (const item of parsed) {
    if (
      Array.isArray(item) &&
      item.length === 2 &&
      typeof item[0] === "string" &&
      typeof item[1] === "string"
    ) {
      entries.push([item[0], item[1]]);
    }
  }
  return entries;
}

function decodeFetchRequestBody(
  ctx: QuickJSContext,
  bodyKind: string,
  bodyPayloadHandle: QuickJSHandle | undefined
): BodyInit | undefined {
  if (bodyKind === "text" && bodyPayloadHandle) {
    return ctx.getString(bodyPayloadHandle);
  }
  if (bodyKind === "bytes") {
    if (!bodyPayloadHandle || ctx.typeof(bodyPayloadHandle) === "undefined") {
      return new Uint8Array(0);
    }
    return readGuestArrayBufferCopy(ctx, bodyPayloadHandle);
  }
  return undefined;
}

function buildFetchPayloadHandle(
  ctx: QuickJSContext,
  outcome: Extract<FetchSettlementOutcome, { ok: true }>
): QuickJSHandle {
  const payloadHandle = ctx.newObject();
  const headersArrayHandle = ctx.newArray();
  const statusHandle = ctx.newNumber(outcome.status);
  const statusTextHandle = ctx.newString(outcome.statusText);
  const urlHandle = ctx.newString(outcome.url);
  const typeHandle = ctx.newString(outcome.type);

  try {
    ctx.setProp(payloadHandle, "status", statusHandle);
    ctx.setProp(payloadHandle, "statusText", statusTextHandle);
    ctx.setProp(payloadHandle, "url", urlHandle);
    ctx.setProp(
      payloadHandle,
      "redirected",
      outcome.redirected ? ctx.true : ctx.false
    );
    ctx.setProp(payloadHandle, "type", typeHandle);

    for (let index = 0; index < outcome.headers.length; index += 1) {
      const [name, value] = outcome.headers[index];
      const pairHandle = ctx.newArray();
      const nameHandle = ctx.newString(name);
      const valueHandle = ctx.newString(value);
      try {
        ctx.setProp(pairHandle, 0, nameHandle);
        ctx.setProp(pairHandle, 1, valueHandle);
        ctx.setProp(headersArrayHandle, index, pairHandle);
      } finally {
        nameHandle.dispose();
        valueHandle.dispose();
        pairHandle.dispose();
      }
    }
    ctx.setProp(payloadHandle, "headers", headersArrayHandle);

    if (outcome.bodyBytes.byteLength > 0) {
      const bodyHandle = ctx.newArrayBuffer(
        toExactArrayBuffer(outcome.bodyBytes)
      );
      try {
        ctx.setProp(payloadHandle, "body", bodyHandle);
      } finally {
        bodyHandle.dispose();
      }
    }

    return payloadHandle;
  } catch (error) {
    payloadHandle.dispose();
    throw error;
  } finally {
    headersArrayHandle.dispose();
    statusHandle.dispose();
    statusTextHandle.dispose();
    urlHandle.dispose();
    typeHandle.dispose();
  }
}

function classifyFetchError(
  error: unknown,
  isAborted: boolean
): Extract<FetchSettlementOutcome, { ok: false }> {
  if (error instanceof FetchPolicyError) {
    return { errorKind: "TypeError", message: error.message, ok: false };
  }
  if (isAborted || (error instanceof Error && error.name === "AbortError")) {
    return {
      errorKind: "AbortError",
      message:
        error instanceof Error && error.message
          ? error.message
          : "The operation was aborted.",
      ok: false,
    };
  }
  if (error instanceof TypeError) {
    return { errorKind: "TypeError", message: error.message, ok: false };
  }
  return {
    errorKind: "Error",
    message: error instanceof Error ? error.message : String(error),
    ok: false,
  };
}

interface ActiveRunState {
  deadlineMs: number;
  deadlineTimerId: ReturnType<typeof setTimeout> | null;
  generation: number;
  id: JsonRpcId;
  returnValue: unknown;
  timeoutMs: number;
}

interface GuestRuntimeHooks {
  flushUnhandledRejections: QuickJSHandle;
  reportError: QuickJSHandle;
  trackPromise: QuickJSHandle;
}

function formatErrorHandle(
  ctx: QuickJSContext,
  errorHandle: QuickJSHandle
): string {
  const errorVal: unknown = ctx.dump(errorHandle);
  if (typeof errorVal === "object" && errorVal !== null) {
    const record = errorVal as Record<string, unknown>;
    const name = record.name || "Error";
    const message = record.message || JSON.stringify(errorVal);
    return `${String(name)}: ${String(message)}`;
  }
  return String(errorVal);
}

function disposeCallResult(
  result: ReturnType<QuickJSContext["callFunction"]>
): void {
  if (result.error) {
    result.error.dispose();
  } else {
    result.value.dispose();
  }
}

function stopTimerEntry(entry: ActiveTimerEntry): void {
  entry.isCleared = true;
  if (entry.hostTimerId !== null) {
    if (entry.isInterval) {
      clearInterval(entry.hostTimerId);
    } else {
      clearTimeout(entry.hostTimerId);
    }
    entry.hostTimerId = null;
  }
  // Defer disposal until callFunction returns if a timer clears itself while running.
  if (!entry.isExecuting && entry.callbackHandle.alive) {
    entry.callbackHandle.dispose();
  }
}

function applyOptionalInitParam<K extends keyof ResolvedQuickJSConfig>(
  target: ResolvedQuickJSConfig,
  params: EngineInitParams,
  key: K
): void {
  if (!Object.hasOwn(params, key)) {
    return;
  }
  const value: unknown = Reflect.get(params, key);
  if (value !== undefined) {
    target[key] = value as ResolvedQuickJSConfig[K];
  }
}

function validateResolvedConfig(config: ResolvedQuickJSConfig): void {
  if (
    typeof config.timeout !== "number" ||
    !Number.isFinite(config.timeout) ||
    config.timeout <= 0
  ) {
    throw new Error("Invalid timeout");
  }

  if (
    typeof config.maxOutputMemory !== "number" ||
    !Number.isFinite(config.maxOutputMemory) ||
    config.maxOutputMemory <= 0 ||
    config.maxOutputMemory > MAX_OUTPUT_MEMORY_BYTES
  ) {
    throw new Error("Invalid maxOutputMemory");
  }

  if (
    typeof config.maxTimers !== "number" ||
    !Number.isInteger(config.maxTimers) ||
    config.maxTimers < MIN_MAX_TIMERS ||
    config.maxTimers > MAX_MAX_TIMERS
  ) {
    throw new Error("Invalid maxTimers");
  }

  if (
    typeof config.maxFetchResponseBytes !== "number" ||
    !Number.isInteger(config.maxFetchResponseBytes) ||
    config.maxFetchResponseBytes < MIN_MAX_FETCH_RESPONSE_BYTES ||
    config.maxFetchResponseBytes > MAX_MAX_FETCH_RESPONSE_BYTES
  ) {
    throw new Error("Invalid maxFetchResponseBytes");
  }

  if (
    typeof config.memoryLimit !== "number" ||
    !Number.isFinite(config.memoryLimit) ||
    config.memoryLimit < 0 ||
    config.memoryLimit > 1024 * 1024 * 1024
  ) {
    // Max 1GB
    throw new Error("Invalid memory limit");
  }
}

function resolveNextConfig(
  baseConfig: ResolvedQuickJSConfig,
  params?: EngineInitParams
): ResolvedQuickJSConfig {
  const nextConfig: ResolvedQuickJSConfig = { ...baseConfig };
  if (params) {
    applyOptionalInitParam(nextConfig, params, "timeout");
    applyOptionalInitParam(nextConfig, params, "maxOutputMemory");
    applyOptionalInitParam(nextConfig, params, "memoryLimit");
    applyOptionalInitParam(nextConfig, params, "maxTimers");
    applyOptionalInitParam(nextConfig, params, "maxFetchResponseBytes");
  }
  validateResolvedConfig(nextConfig);
  return nextConfig;
}

type NotificationHandler = (
  method: string,
  params?: object,
  transfer?: Transferable[]
) => void;
type ResponseSender = (
  response: JsonRpcOkResponse | JsonRpcFailResponse
) => void;

function getMonotonicTimeMs(): number {
  return typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function decodePrimitiveArgs(
  ctx: QuickJSContext,
  tags: string,
  valueHandles: QuickJSHandle[]
): OutputPrimitiveValue[] | null {
  const values: OutputPrimitiveValue[] = [];
  let argIndex = 0;

  for (const tag of tags) {
    switch (tag) {
      case "n":
        values.push(null);
        break;
      case "u":
        values.push(undefined);
        break;
      case "f":
        values.push(false);
        break;
      case "t":
        values.push(true);
        break;
      case "d": {
        const handle = valueHandles[argIndex];
        if (!handle) {
          return null;
        }
        values.push(ctx.getNumber(handle));
        argIndex += 1;
        break;
      }
      case "s": {
        const handle = valueHandles[argIndex];
        if (!handle) {
          return null;
        }
        values.push(ctx.getString(handle));
        argIndex += 1;
        break;
      }
      case "b": {
        const handle = valueHandles[argIndex];
        if (!handle) {
          return null;
        }
        values.push(BigInt(ctx.getString(handle)));
        argIndex += 1;
        break;
      }
      default:
        return null;
    }
  }

  return values;
}

let quickjsModulePromise: Promise<QuickJSWASMModule> | null = null;

function unwrapModuleLoader(
  imported: Awaited<ReturnType<QuickJSSyncVariant["importModuleLoader"]>>
): EmscriptenModuleLoader<QuickJSEmscriptenModule> {
  if (typeof imported === "function") {
    return imported;
  }
  return typeof imported.default === "function"
    ? imported.default
    : imported.default.default;
}

// Start Emscripten's single-pass instantiateStreaming as soon as the loader arrives
// so WASM fetch and compile overlap with FFI and QuickJS wrapper module loading.
const eagerReleaseSyncVariant: QuickJSSyncVariant = {
  importFFI: RELEASE_SYNC.importFFI,
  async importModuleLoader() {
    const loadModule = unwrapModuleLoader(
      await RELEASE_SYNC.importModuleLoader()
    );
    const wasmModulePromise = loadModule();
    wasmModulePromise.catch(() => {
      // newQuickJSWASMModuleFromVariant reports errors when it awaits the loader.
    });
    return () => wasmModulePromise;
  },
  type: RELEASE_SYNC.type,
};

function loadQuickJSModule(): Promise<QuickJSWASMModule> {
  if (!quickjsModulePromise) {
    quickjsModulePromise = newQuickJSWASMModuleFromVariant(
      eagerReleaseSyncVariant
    ).catch((error: unknown) => {
      quickjsModulePromise = null;
      throw error;
    });
  }
  return quickjsModulePromise;
}

/**
 * Starts loading the QuickJS WebAssembly module in the background.
 * Ignores errors here so subsequent `INIT` calls retry and report them over RPC.
 */
export function preloadQuickJSModule(): void {
  loadQuickJSModule().catch(() => {
    // Defer error surfacing to the explicit INIT RPC lifecycle.
  });
}

/**
 * QuickJS engine that responds to RPC protocol messages.
 * Integrates quickjs-emscripten to execute arbitrary code safely.
 */
export class QuickJSEngineAdapter {
  readonly id = defaultCapabilities.id;
  readonly #allowPrivateNetwork: boolean;
  #config: ResolvedQuickJSConfig;
  #runtime: QuickJSRuntime | null = null;
  #context: QuickJSContext | null = null;
  #sendResponse: ResponseSender;
  #onNotification: NotificationHandler;
  readonly #outputBatchWriter = new OutputBatchWriter();
  #batchStartTimeMs: number | null = null;
  #lastBatchFlushTimeMs: number | null = null;
  #emitsSinceClockCheck = 0;
  #contextGeneration = 0;
  #contextStartMonotonicMs = 0;
  #contextLastPerfNowMs = 0;
  #contextTimeOriginMs = 0;
  readonly #activeTimers = new Map<number, ActiveTimerEntry>();
  readonly #activeFetches = new Map<number, ActiveFetchEntry>();
  #nextTimerId = 1;
  #currentTimerNestingLevel = 0;
  #activeRun: ActiveRunState | null = null;
  #runtimeHooks: GuestRuntimeHooks | null = null;

  constructor(config: QuickJSEngineConfig = {}) {
    this.#allowPrivateNetwork = config.allowPrivateNetwork === true;
    this.#config = {
      maxFetchResponseBytes:
        config.maxFetchResponseBytes ?? DEFAULT_MAX_FETCH_RESPONSE_BYTES,
      maxOutputMemory:
        config.maxOutputMemory ?? DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
      maxTimers: config.maxTimers ?? DEFAULT_MAX_TIMERS,
      memoryLimit: config.memoryLimit ?? 1024 * 1024 * 100, // 100MB default
      timeout: config.timeout ?? 30_000,
    };
    this.#sendResponse = () => {
      throw new Error("Response sender not configured");
    };
    this.#onNotification = () => {
      /* noop */
    };
  }

  /**
   * Configures the response sender and notification handler.
   */
  setup(
    sendResponse: ResponseSender,
    onNotification: NotificationHandler
  ): void {
    this.#sendResponse = sendResponse;
    this.#onNotification = onNotification;
  }

  /**
   * Disposes the engine and frees WebAssembly memory.
   */
  dispose(): void {
    this.#contextGeneration += 1;
    this.#clearActiveRun();
    this.#cancelAllAsyncWork();
    this.#disposeRuntimeHooks();
    this.#resetOutputBatch();
    this.#context?.dispose();
    this.#context = null;
    this.#runtime?.dispose();
    this.#runtime = null;
  }

  #flushPendingOutputBatchIfDue(): void {
    if (this.#batchStartTimeMs === null) {
      return;
    }
    const nowMs = getMonotonicTimeMs();
    if (nowMs - this.#batchStartTimeMs >= BATCH_FLUSH_INTERVAL_MS) {
      this.#flushOutputBatch(nowMs);
    }
  }

  #maybeFlushOutputBatch(): void {
    if (this.#outputBatchWriter.byteLength >= BATCH_FLUSH_BYTE_THRESHOLD) {
      this.#flushOutputBatch(getMonotonicTimeMs());
      return;
    }

    if (this.#batchStartTimeMs === null) {
      const nowMs = getMonotonicTimeMs();
      if (
        this.#lastBatchFlushTimeMs !== null &&
        nowMs - this.#lastBatchFlushTimeMs >= BATCH_FLUSH_INTERVAL_MS
      ) {
        this.#flushOutputBatch(nowMs);
        return;
      }
      this.#batchStartTimeMs = nowMs;
      this.#emitsSinceClockCheck = 0;
      return;
    }

    if (this.#outputBatchWriter.count > BATCH_CLOCK_CHECK_STRIDE) {
      this.#emitsSinceClockCheck += 1;
      if (this.#emitsSinceClockCheck < BATCH_CLOCK_CHECK_STRIDE) {
        return;
      }
      this.#emitsSinceClockCheck = 0;
    }

    this.#flushPendingOutputBatchIfDue();
  }

  #flushOutputBatch(flushedAtMs?: number): void {
    const batch = this.#outputBatchWriter.flush();
    this.#batchStartTimeMs = null;
    this.#emitsSinceClockCheck = 0;
    this.#lastBatchFlushTimeMs = flushedAtMs ?? null;
    if (batch !== null) {
      this.#onNotification(EngineMethod.OutputBatch, batch, [batch.buffer]);
    }
  }

  #resetOutputBatch(): void {
    this.#outputBatchWriter.reset();
    this.#batchStartTimeMs = null;
    this.#emitsSinceClockCheck = 0;
    this.#lastBatchFlushTimeMs = null;
  }

  /**
   * Handles incoming JSON-RPC messages from the orchestrator.
   */
  handleMessage(message: JsonRpcMessage): void {
    if (!isHostToEngineRequest(message)) {
      return;
    }

    switch (message.method) {
      case EngineMethod.Init:
        this.#handleInit(message.id, message.params);
        break;
      case EngineMethod.Run:
        this.#handleRun(message.id, message.params);
        break;
      case EngineMethod.Reset:
        this.#handleReset(message.id);
        break;
      default:
        // Ignore unknown methods
        break;
    }
  }

  async #handleInit(id: JsonRpcId, params?: EngineInitParams): Promise<void> {
    try {
      const nextConfig = resolveNextConfig(this.#config, params);
      const qjs = await loadQuickJSModule();
      this.#rejectActiveRun("A new init stopped the active run.");
      this.dispose();
      this.#config = nextConfig;

      this.#runtime = qjs.newRuntime();
      if (this.#config.memoryLimit > 0) {
        this.#runtime.setMemoryLimit(this.#config.memoryLimit);
      }

      this.#initializeContext();

      this.#sendResponse({
        id,
        jsonrpc: "2.0",
        result: {
          maxFetchResponseBytes: this.#config.maxFetchResponseBytes,
          maxOutputMemory: this.#config.maxOutputMemory,
          maxTimers: this.#config.maxTimers,
          timeout: this.#config.timeout,
          ...defaultCapabilities,
        },
      });
    } catch (error) {
      this.#sendResponse({
        error: {
          code: RpcErrorCode.ServerError,
          message: `Init failed: ${error instanceof Error ? error.message : String(error)}`,
        },
        id,
        jsonrpc: "2.0",
      });
    }
  }

  #failSyncRun(id: JsonRpcId, message: string): void {
    this.#cancelAllAsyncWork();
    this.#clearActiveRun();
    this.#flushOutputBatch();
    this.#sendResponse({
      error: { code: RpcErrorCode.InternalError, message },
      id,
      jsonrpc: "2.0",
    });
  }

  #armActiveRunDeadline(generation: number, deadlineMs: number): void {
    if (!this.#activeRun) {
      return;
    }
    const remainingMs = Math.max(0, deadlineMs - Date.now());
    if (remainingMs <= 0) {
      this.#failActiveRunWithTimeout();
      return;
    }
    this.#activeRun.deadlineTimerId = setTimeout(() => {
      if (
        this.#activeRun?.generation === generation &&
        this.#contextGeneration === generation
      ) {
        this.#failActiveRunWithTimeout();
      }
    }, remainingMs);
  }

  #handleRun(id: JsonRpcId, params?: Partial<EngineRunParams>): void {
    if (!(this.#context && this.#runtime)) {
      this.#sendResponse({
        error: {
          code: RpcErrorCode.ServerError,
          message: "Engine not initialized",
        },
        id,
        jsonrpc: "2.0",
      });
      return;
    }

    if (this.#activeRun !== null) {
      this.#sendResponse({
        error: {
          code: RpcErrorCode.ServerError,
          message: "An execution is active.",
        },
        id,
        jsonrpc: "2.0",
      });
      return;
    }

    const executionTimeoutMs = this.#config.timeout;
    const deadlineMs = Date.now() + executionTimeoutMs;
    const generation = this.#contextGeneration;
    let wasInterruptedByDeadline = false;
    let valueMsg: unknown;

    this.#activeRun = {
      deadlineMs,
      deadlineTimerId: null,
      generation,
      id,
      returnValue: undefined,
      timeoutMs: executionTimeoutMs,
    };

    this.#armDeadlineInterrupt(deadlineMs, () => {
      wasInterruptedByDeadline = true;
    });

    try {
      const result = this.#context.evalCode(params?.code ?? "");

      if (result.error || wasInterruptedByDeadline) {
        const errorMsg = result.error
          ? formatErrorHandle(this.#context, result.error)
          : "InternalError: interrupted";
        disposeCallResult(result);
        this.#failSyncRun(id, errorMsg);
        return;
      }

      this.#trackIfPromise(result.value);
      valueMsg = this.#safeDump(result.value);
      result.value.dispose();
      this.#activeRun.returnValue = valueMsg;

      const drainStatus = this.#drainMicrotasksUnderInterrupt(
        generation,
        () => wasInterruptedByDeadline
      );
      if (drainStatus === "timeout") {
        this.#failActiveRunWithTimeout("InternalError: interrupted");
        return;
      }
    } catch (error) {
      this.#failSyncRun(
        id,
        `Execution failed: ${error instanceof Error ? error.message : String(error)}`
      );
      return;
    } finally {
      this.#runtime?.removeInterruptHandler();
    }

    if (
      generation !== this.#contextGeneration ||
      this.#activeRun?.generation !== generation
    ) {
      return;
    }

    this.#flushOutputBatch();
    if (!this.#hasActiveAsyncWork()) {
      this.#clearActiveRun();
      this.#sendResponse({
        id,
        jsonrpc: "2.0",
        result: { executed: true, value: valueMsg },
      });
      return;
    }

    this.#armActiveRunDeadline(generation, deadlineMs);
  }

  /**
   * Resets the execution context within the existing runtime.
   * Advances the context generation, cancels pending async work, rejects any
   * awaiting run, disposes the current QuickJSContext, and creates a fresh one
   * with all preludes re-injected.
   *
   * @param id - JSON-RPC request ID for the response.
   */
  #handleReset(id: JsonRpcId): void {
    if (!this.#runtime) {
      this.#sendResponse({
        error: {
          code: RpcErrorCode.ServerError,
          message: "Engine not initialized",
        },
        id,
        jsonrpc: "2.0",
      });
      return;
    }

    try {
      this.#contextGeneration += 1;
      this.#rejectActiveRun("A reset stopped the active run.");
      this.#cancelAllAsyncWork();
      this.#disposeRuntimeHooks();
      this.#resetOutputBatch();
      this.#context?.dispose();
      this.#context = null;
      this.#initializeContext();

      this.#sendResponse({
        id,
        jsonrpc: "2.0",
        result: { reset: true },
      });
    } catch (error) {
      this.#sendResponse({
        error: {
          code: RpcErrorCode.ServerError,
          message: `Reset failed: ${error instanceof Error ? error.message : String(error)}`,
        },
        id,
        jsonrpc: "2.0",
      });
    }
  }

  #initializeContext(): void {
    if (!this.#runtime) {
      return;
    }
    const startMonotonicMs = getMonotonicTimeMs();
    this.#contextStartMonotonicMs = startMonotonicMs;
    this.#contextLastPerfNowMs = 0;
    this.#contextTimeOriginMs =
      typeof performance !== "undefined" &&
      typeof performance.timeOrigin === "number" &&
      Number.isFinite(performance.timeOrigin)
        ? performance.timeOrigin + startMonotonicMs
        : Date.now();
    this.#nextTimerId = 1;
    this.#currentTimerNestingLevel = 0;
    this.#context = this.#runtime.newContext();
    this.#injectSecurityPrelude();
    this.#injectConsole();
    this.#injectWebApis();
  }

  #armDeadlineInterrupt(deadlineMs: number, onInterrupt: () => void): void {
    this.#runtime?.setInterruptHandler(() => {
      if (Date.now() >= deadlineMs) {
        onInterrupt();
        return true;
      }
      this.#flushPendingOutputBatchIfDue();
      return false;
    });
  }

  #hasActiveAsyncWork(): boolean {
    if (this.#activeFetches.size > 0) {
      return true;
    }
    for (const entry of this.#activeTimers.values()) {
      if (entry.isReferenced) {
        return true;
      }
    }
    return false;
  }

  #clearActiveRun(): void {
    const deadlineTimerId = this.#activeRun?.deadlineTimerId;
    if (deadlineTimerId !== null && deadlineTimerId !== undefined) {
      clearTimeout(deadlineTimerId);
    }
    this.#activeRun = null;
  }

  #rejectActiveRun(message: string): void {
    const run = this.#activeRun;
    if (!run) {
      return;
    }
    this.#clearActiveRun();
    this.#sendResponse({
      error: {
        code: RpcErrorCode.ServerError,
        message,
      },
      id: run.id,
      jsonrpc: "2.0",
    });
  }

  #settleActiveRunIfIdle(): void {
    const run = this.#activeRun;
    if (
      !run ||
      run.generation !== this.#contextGeneration ||
      this.#hasActiveAsyncWork()
    ) {
      return;
    }
    this.#clearActiveRun();
    this.#flushOutputBatch();
    this.#sendResponse({
      id: run.id,
      jsonrpc: "2.0",
      result: { executed: true, value: run.returnValue },
    });
  }

  #failActiveRunWithTimeout(customMessage?: string): void {
    const run = this.#activeRun;
    this.#clearActiveRun();
    this.#cancelAllAsyncWork();
    this.#flushOutputBatch();
    if (!run) {
      return;
    }
    const message =
      customMessage ??
      `Execution interrupted: timed out after ${run.timeoutMs} ms.`;
    this.#sendResponse({
      error: {
        code: RpcErrorCode.InternalError,
        message,
      },
      id: run.id,
      jsonrpc: "2.0",
    });
  }

  #clearTimerById(timerId: number): void {
    const entry = this.#activeTimers.get(timerId);
    if (!entry) {
      return;
    }
    this.#activeTimers.delete(timerId);
    stopTimerEntry(entry);
  }

  #cancelAllAsyncWork(): void {
    const timerEntries = Array.from(this.#activeTimers.values());
    this.#activeTimers.clear();
    for (const entry of timerEntries) {
      stopTimerEntry(entry);
    }

    const fetchEntries = Array.from(this.#activeFetches.values());
    this.#activeFetches.clear();
    for (const entry of fetchEntries) {
      entry.isSettled = true;
      entry.controller.abort();
      if (entry.deferred.alive) {
        entry.deferred.dispose();
      }
    }
  }

  #disposeRuntimeHooks(): void {
    if (!this.#runtimeHooks) {
      return;
    }
    const { flushUnhandledRejections, reportError, trackPromise } =
      this.#runtimeHooks;
    if (flushUnhandledRejections.alive) {
      flushUnhandledRejections.dispose();
    }
    if (reportError.alive) {
      reportError.dispose();
    }
    if (trackPromise.alive) {
      trackPromise.dispose();
    }
    this.#runtimeHooks = null;
  }

  #trackIfPromise(handle: QuickJSHandle): void {
    if (!(this.#context && this.#runtimeHooks?.trackPromise.alive)) {
      return;
    }
    const state = this.#context.getPromiseState(handle);
    if ((state as { notAPromise?: boolean }).notAPromise) {
      return;
    }
    if (state.type === "fulfilled") {
      state.value.dispose();
    } else if (state.type === "rejected") {
      state.error.dispose();
    }
    const trackResult = this.#context.callFunction(
      this.#runtimeHooks.trackPromise,
      this.#context.undefined,
      handle
    );
    disposeCallResult(trackResult);
  }

  #reportGuestError(errorHandle: QuickJSHandle): void {
    if (!this.#context) {
      return;
    }
    if (this.#runtimeHooks?.reportError.alive) {
      const reportResult = this.#context.callFunction(
        this.#runtimeHooks.reportError,
        this.#context.undefined,
        errorHandle
      );
      const didFail = Boolean(reportResult.error);
      disposeCallResult(reportResult);
      if (!didFail) {
        return;
      }
    }
    const message = formatErrorHandle(this.#context, errorHandle);
    this.#outputBatchWriter.appendPrimitiveTokens("error", [message]);
    this.#maybeFlushOutputBatch();
  }

  #flushUnhandledRejections(): void {
    if (
      !(this.#context && this.#runtimeHooks?.flushUnhandledRejections.alive)
    ) {
      return;
    }
    const flushResult = this.#context.callFunction(
      this.#runtimeHooks.flushUnhandledRejections,
      this.#context.undefined
    );
    disposeCallResult(flushResult);
  }

  #drainMicrotasksUnderInterrupt(
    generation: number,
    wasInterrupted: () => boolean
  ): "ok" | "timeout" {
    while (
      generation === this.#contextGeneration &&
      this.#runtime?.hasPendingJob()
    ) {
      const jobResult = this.#runtime.executePendingJobs();
      if (jobResult.error) {
        if (wasInterrupted()) {
          jobResult.error.dispose();
          return "timeout";
        }
        this.#reportGuestError(jobResult.error);
        jobResult.error.dispose();
      } else {
        break;
      }
    }

    if (generation !== this.#contextGeneration) {
      return "ok";
    }

    this.#flushUnhandledRejections();
    if (wasInterrupted()) {
      return "timeout";
    }
    return "ok";
  }

  #handleTimerCallResult(
    entry: ActiveTimerEntry,
    callResult: ReturnType<QuickJSContext["callFunction"]>,
    wasInterruptedByDeadline: boolean
  ): boolean {
    if (entry.generation !== this.#contextGeneration) {
      disposeCallResult(callResult);
      return false;
    }

    if (wasInterruptedByDeadline) {
      disposeCallResult(callResult);
      this.#failActiveRunWithTimeout("InternalError: interrupted");
      return false;
    }

    if (callResult.error) {
      this.#reportGuestError(callResult.error);
      callResult.error.dispose();
    } else {
      this.#trackIfPromise(callResult.value);
      callResult.value.dispose();
    }
    return true;
  }

  #invokeTimerCallback(entry: ActiveTimerEntry): void {
    if (
      entry.generation !== this.#contextGeneration ||
      entry.isCleared ||
      !(this.#context && this.#runtime)
    ) {
      return;
    }

    if (!entry.isInterval) {
      this.#activeTimers.delete(entry.id);
      entry.isCleared = true;
    }

    entry.isExecuting = true;
    const previousNestingLevel = this.#currentTimerNestingLevel;
    this.#currentTimerNestingLevel = entry.nestingLevel;
    const deadlineMs = this.#activeRun
      ? this.#activeRun.deadlineMs
      : Date.now() + this.#config.timeout;
    let wasInterruptedByDeadline = false;

    this.#armDeadlineInterrupt(deadlineMs, () => {
      wasInterruptedByDeadline = true;
    });

    try {
      const callResult = this.#context.callFunction(
        entry.callbackHandle,
        this.#context.global
      );
      if (
        !this.#handleTimerCallResult(
          entry,
          callResult,
          wasInterruptedByDeadline
        )
      ) {
        return;
      }

      const drainStatus = this.#drainMicrotasksUnderInterrupt(
        entry.generation,
        () => wasInterruptedByDeadline
      );
      if (drainStatus === "timeout") {
        this.#failActiveRunWithTimeout("InternalError: interrupted");
        return;
      }

      if (entry.generation === this.#contextGeneration) {
        this.#flushOutputBatch();
      }
    } catch (error) {
      if (entry.generation === this.#contextGeneration) {
        const message = error instanceof Error ? error.message : String(error);
        this.#outputBatchWriter.appendPrimitiveTokens("error", [message]);
        this.#flushOutputBatch();
      }
    } finally {
      this.#currentTimerNestingLevel = previousNestingLevel;
      this.#runtime?.removeInterruptHandler();
      entry.isExecuting = false;
      if (entry.isCleared && entry.callbackHandle.alive) {
        entry.callbackHandle.dispose();
      }
      this.#settleActiveRunIfIdle();
    }
  }

  /**
   * Safely serializes a QuickJSHandle to a native JS value.
   *
   * Uses getPromiseState() to distinguish between regular values
   * and Promises. For non-Promises, getPromiseState returns
   * `{ type: "fulfilled", value: handle, notAPromise: true }`
   * where `value` is the same handle reference. For actual
   * Promises, it returns a separate handle to the resolved value
   * (or error) that must be disposed independently.
   *
   * Calling dump() directly on a Promise handle crashes with
   * "Lifetime not alive" because WASM-backed promise internals
   * are not safely traversable.
   */
  #safeDump(handle: QuickJSHandle): unknown {
    if (!this.#context) {
      return;
    }

    const state = this.#context.getPromiseState(handle);

    if ((state as { notAPromise?: boolean }).notAPromise) {
      // Regular value — state.value IS the same handle, do NOT dispose it.
      return this.#context.dump(handle);
    }

    if (state.type === "fulfilled") {
      const value = this.#context.dump(state.value);
      state.value.dispose();
      return value;
    }

    if (state.type === "rejected") {
      state.error.dispose();
    }
  }

  #injectSecurityPrelude(): void {
    if (!this.#context) {
      return;
    }

    const ctx = this.#context;

    // 1. Freeze critical Object.prototype properties and prevent extensions
    const prelude = `
      (function() {
        var props = [
          'constructor', '__proto__', 'toString', 'valueOf',
          'hasOwnProperty', '__defineGetter__', '__defineSetter__',
          '__lookupGetter__', '__lookupSetter__'
        ];
        for (var i = 0; i < props.length; i++) {
          var prop = props[i];
          try {
            Object.defineProperty(Object.prototype, prop, {
              configurable: false,
              writable: false,
              value: Object.prototype[prop]
            });
          } catch (e) {}
        }
        Object.preventExtensions(Object.prototype);
      })();
    `;
    const result = ctx.evalCode(prelude);
    if (result.error) {
      result.error.dispose();
    } else {
      result.value.dispose();
    }

    // 2. Shadow Function and eval via host API — guest-side
    //    defineProperty fails on non-configurable QuickJS built-ins
    ctx.setProp(ctx.global, "Function", ctx.undefined);
    ctx.setProp(ctx.global, "eval", ctx.undefined);
  }

  #injectConsole(): void {
    if (!this.#context) {
      return;
    }
    const ctx = this.#context;

    // Avoid ctx.typeof on the primitive fast path because quickjs-emscripten
    // does not report BigInt types accurately through typeof.
    const emitPrimitivesHandle = ctx.newFunction(
      "__glyphide_emit_primitives__",
      (methodHandle, tagsHandle, ...valueHandles) => {
        const method = ctx.getString(methodHandle);
        const tags = ctx.getString(tagsHandle);
        const values = decodePrimitiveArgs(ctx, tags, valueHandles);
        if (values === null) {
          return;
        }
        this.#outputBatchWriter.appendPrimitiveTokens(method, values);
        this.#maybeFlushOutputBatch();
      }
    );

    const emitJsonHandle = ctx.newFunction(
      "__glyphide_emit_json__",
      (methodHandle, jsonHandle) => {
        const method = ctx.getString(methodHandle);
        const json = ctx.getString(jsonHandle);
        this.#outputBatchWriter.appendRawJsonTokens(method, json);
        this.#maybeFlushOutputBatch();
      }
    );

    ctx.setProp(
      ctx.global,
      "__glyphide_emit_primitives__",
      emitPrimitivesHandle
    );
    ctx.setProp(ctx.global, "__glyphide_emit_json__", emitJsonHandle);
    emitPrimitivesHandle.dispose();
    emitJsonHandle.dispose();

    // consoleAstSource captures and deletes both global emit bindings immediately.
    const result = ctx.evalCode(consoleAstSource);
    if (result.error) {
      result.error.dispose();
    } else {
      result.value.dispose();
    }
  }

  #injectWebApis(): void {
    if (!this.#context) {
      return;
    }
    const ctx = this.#context;

    const scheduleTimerHandle = ctx.newFunction(
      "__glyphide_schedule_timer__",
      (callbackHandle, delayHandle, isIntervalHandle) => {
        if (ctx.typeof(callbackHandle) !== "function") {
          return ctx.newNumber(-1);
        }
        if (this.#activeTimers.size >= this.#config.maxTimers) {
          return ctx.newNumber(-1);
        }

        const rawDelay = ctx.getNumber(delayHandle);
        const isInterval = ctx.dump(isIntervalHandle) === true;
        const normalizedDelay =
          Number.isFinite(rawDelay) && rawDelay > 0 ? rawDelay : 0;
        const nextNestingLevel = this.#currentTimerNestingLevel + 1;
        const shouldClamp =
          isInterval || nextNestingLevel > MAX_UNCLAMPED_NESTING_DEPTH;
        const effectiveDelayMs = Math.min(
          shouldClamp
            ? Math.max(normalizedDelay, MIN_CLAMPED_TIMER_DELAY_MS)
            : normalizedDelay,
          MAX_HOST_TIMER_DELAY_MS
        );

        const timerId = this.#nextTimerId;
        this.#nextTimerId += 1;
        const generation = this.#contextGeneration;
        const duplicatedCallback = callbackHandle.dup();

        const entry: ActiveTimerEntry = {
          callbackHandle: duplicatedCallback,
          generation,
          hostTimerId: null,
          id: timerId,
          isCleared: false,
          isExecuting: false,
          isInterval,
          isReferenced: true,
          nestingLevel: nextNestingLevel,
        };

        entry.hostTimerId = isInterval
          ? setInterval(() => {
              this.#invokeTimerCallback(entry);
            }, effectiveDelayMs)
          : setTimeout(() => {
              this.#invokeTimerCallback(entry);
            }, effectiveDelayMs);

        this.#activeTimers.set(timerId, entry);
        return ctx.newNumber(timerId);
      }
    );

    const clearTimerHandle = ctx.newFunction(
      "__glyphide_clear_timer__",
      (timerIdHandle) => {
        const timerId = ctx.getNumber(timerIdHandle);
        this.#clearTimerById(timerId);
      }
    );

    const setTimerReferencedHandle = ctx.newFunction(
      "__glyphide_set_timer_ref__",
      (timerIdHandle, isReferencedHandle) => {
        const timerId = ctx.getNumber(timerIdHandle);
        const isReferenced = ctx.dump(isReferencedHandle) === true;
        const entry = this.#activeTimers.get(timerId);
        if (entry) {
          entry.isReferenced = isReferenced;
        }
      }
    );

    const abortFetchHandle = ctx.newFunction(
      "__glyphide_abort_fetch__",
      (requestIdHandle) => {
        const requestId = ctx.getNumber(requestIdHandle);
        const entry = this.#activeFetches.get(requestId);
        if (!entry || entry.isSettled) {
          return;
        }
        // Abort listener settles asynchronously via queueMicrotask to avoid
        // re-entering QuickJS while guest code is still on the WASM stack.
        entry.controller.abort();
      }
    );

    const fetchHandle = ctx.newFunction(
      "__glyphide_fetch__",
      (
        requestIdHandle,
        urlHandle,
        methodHandle,
        headersJsonHandle,
        bodyKindHandle,
        bodyPayloadHandle
      ) => {
        const requestId = ctx.getNumber(requestIdHandle);
        const url = ctx.getString(urlHandle);
        const method = ctx.getString(methodHandle);
        const headersJson = ctx.getString(headersJsonHandle);
        const bodyKind = ctx.getString(bodyKindHandle);
        const body = decodeFetchRequestBody(ctx, bodyKind, bodyPayloadHandle);
        const headers = parseHeadersJson(headersJson);

        const deferred = ctx.newPromise();
        const entry: ActiveFetchEntry = {
          controller: new AbortController(),
          deferred,
          generation: this.#contextGeneration,
          isSettled: false,
          requestId,
        };
        this.#activeFetches.set(requestId, entry);
        void this.#runHostFetch(entry, { body, headers, method, url });
        return deferred.handle;
      }
    );

    ctx.setProp(ctx.global, "__glyphide_schedule_timer__", scheduleTimerHandle);
    ctx.setProp(ctx.global, "__glyphide_clear_timer__", clearTimerHandle);
    ctx.setProp(
      ctx.global,
      "__glyphide_set_timer_ref__",
      setTimerReferencedHandle
    );
    ctx.setProp(ctx.global, "__glyphide_abort_fetch__", abortFetchHandle);
    ctx.setProp(ctx.global, "__glyphide_fetch__", fetchHandle);
    scheduleTimerHandle.dispose();
    clearTimerHandle.dispose();
    setTimerReferencedHandle.dispose();
    abortFetchHandle.dispose();
    fetchHandle.dispose();

    registerUtilityHostBridges(ctx, {
      getContextElapsedMs: () => {
        const elapsed = Math.max(
          0,
          getMonotonicTimeMs() - this.#contextStartMonotonicMs
        );
        if (elapsed > this.#contextLastPerfNowMs) {
          this.#contextLastPerfNowMs = elapsed;
        }
        return this.#contextLastPerfNowMs;
      },
    });

    const result = ctx.evalCode(
      buildWebApisPreludeSource(
        this.#config.maxTimers,
        this.#contextTimeOriginMs
      )
    );
    if (result.error) {
      const message = formatErrorHandle(ctx, result.error);
      result.error.dispose();
      throw new Error(`Web API prelude failed: ${message}`);
    }

    const flushUnhandledRejections = ctx.getProp(
      result.value,
      "flushUnhandledRejections"
    );
    const reportError = ctx.getProp(result.value, "reportError");
    const trackPromise = ctx.getProp(result.value, "trackPromise");
    result.value.dispose();

    this.#runtimeHooks = {
      flushUnhandledRejections,
      reportError,
      trackPromise,
    };
  }

  #isFetchEntryActive(entry: ActiveFetchEntry): boolean {
    return !entry.isSettled && entry.generation === this.#contextGeneration;
  }

  #applyFetchOutcome(
    ctx: QuickJSContext,
    entry: ActiveFetchEntry,
    outcome: FetchSettlementOutcome
  ): void {
    if (!outcome.ok) {
      this.#rejectFetchDeferred(entry, outcome);
      return;
    }
    try {
      const payloadHandle = buildFetchPayloadHandle(ctx, outcome);
      entry.deferred.resolve(payloadHandle);
      payloadHandle.dispose();
    } catch (error) {
      this.#rejectFetchDeferred(entry, {
        errorKind: "TypeError",
        message:
          error instanceof Error
            ? `Failed to transfer response body: ${error.message}`
            : "Failed to transfer response body.",
        ok: false,
      });
    }
  }

  async #runHostFetch(
    entry: ActiveFetchEntry,
    request: HostFetchRequest
  ): Promise<void> {
    // Yield one microtask so policy errors never settle synchronously while
    // QuickJS evalCode/callFunction is still on the WASM stack.
    await Promise.resolve();

    if (!this.#isFetchEntryActive(entry)) {
      return;
    }

    if (entry.controller.signal.aborted) {
      this.#settleFetchEntry(entry, {
        errorKind: "AbortError",
        message: "The operation was aborted.",
        ok: false,
      });
      return;
    }

    let activeResponse: Response | null = null;
    const onAbort = () => {
      if (entry.controller.signal.reason instanceof FetchPolicyError) {
        return;
      }
      cancelStreamSafely(activeResponse?.body);
      queueMicrotask(() => {
        if (this.#isFetchEntryActive(entry)) {
          this.#settleFetchEntry(entry, {
            errorKind: "AbortError",
            message: "The operation was aborted.",
            ok: false,
          });
        }
      });
    };

    entry.controller.signal.addEventListener("abort", onAbort, { once: true });

    try {
      const policyOptions = {
        allowPrivateNetwork: this.#allowPrivateNetwork,
      };
      const validatedUrl = assertFetchUrlAllowed(request.url, policyOptions);
      const sanitizedHeaders = sanitizeRequestHeaders(request.headers);

      const requestInit: RequestInit = {
        credentials: "omit",
        headers: new Headers(sanitizedHeaders),
        method: request.method,
        mode: "cors",
        redirect: "follow",
        signal: entry.controller.signal,
      };
      if (request.body !== undefined) {
        requestInit.body = request.body;
      }

      const response = await globalThis.fetch(validatedUrl.href, requestInit);
      activeResponse = response;

      if (!this.#isFetchEntryActive(entry)) {
        cancelStreamSafely(response.body);
        return;
      }

      try {
        assertFetchResponseUrlAllowed(response.url, policyOptions);
      } catch (redirectError) {
        cancelStreamSafely(response.body);
        entry.controller.abort(redirectError);
        throw redirectError;
      }

      const bodyBytes = await readBoundedResponseBody(
        response,
        this.#config.maxFetchResponseBytes,
        entry.controller
      );

      if (!this.#isFetchEntryActive(entry)) {
        return;
      }

      const responseHeaders = sanitizeResponseHeaders(response.headers);
      this.#settleFetchEntry(entry, {
        bodyBytes,
        headers: responseHeaders,
        ok: true,
        redirected: Boolean(response.redirected),
        status: response.status,
        statusText: response.statusText ?? "",
        type: response.type || "default",
        url: response.url || validatedUrl.href,
      });
    } catch (error) {
      if (!this.#isFetchEntryActive(entry)) {
        return;
      }
      this.#settleFetchEntry(
        entry,
        classifyFetchError(error, entry.controller.signal.aborted)
      );
    } finally {
      entry.controller.signal.removeEventListener("abort", onAbort);
    }
  }

  #settleFetchEntry(
    entry: ActiveFetchEntry,
    outcome: FetchSettlementOutcome
  ): void {
    if (!(this.#isFetchEntryActive(entry) && this.#context && this.#runtime)) {
      return;
    }

    entry.isSettled = true;
    this.#activeFetches.delete(entry.requestId);

    const deadlineMs = this.#activeRun
      ? this.#activeRun.deadlineMs
      : Date.now() + this.#config.timeout;
    if (this.#activeRun && Date.now() >= deadlineMs) {
      if (entry.deferred.alive) {
        entry.deferred.dispose();
      }
      this.#failActiveRunWithTimeout();
      return;
    }

    let wasInterruptedByDeadline = false;
    this.#armDeadlineInterrupt(deadlineMs, () => {
      wasInterruptedByDeadline = true;
    });

    try {
      this.#applyFetchOutcome(this.#context, entry, outcome);

      const drainStatus = this.#drainMicrotasksUnderInterrupt(
        entry.generation,
        () => wasInterruptedByDeadline
      );
      if (drainStatus === "timeout") {
        this.#failActiveRunWithTimeout("InternalError: interrupted");
        return;
      }

      if (entry.generation === this.#contextGeneration) {
        this.#flushOutputBatch();
      }
    } catch (error) {
      if (entry.generation === this.#contextGeneration) {
        const message = error instanceof Error ? error.message : String(error);
        this.#outputBatchWriter.appendPrimitiveTokens("error", [message]);
        this.#flushOutputBatch();
      }
    } finally {
      this.#runtime?.removeInterruptHandler();
      if (entry.deferred.alive) {
        entry.deferred.dispose();
      }
      this.#settleActiveRunIfIdle();
    }
  }

  #rejectFetchDeferred(
    entry: ActiveFetchEntry,
    outcome: Extract<FetchSettlementOutcome, { ok: false }>
  ): void {
    if (!(this.#context && entry.deferred.alive)) {
      return;
    }
    const ctx = this.#context;
    const errorHandle = ctx.newObject();
    const kindHandle = ctx.newString(outcome.errorKind);
    const messageHandle = ctx.newString(outcome.message);
    try {
      ctx.setProp(errorHandle, "errorKind", kindHandle);
      ctx.setProp(errorHandle, "message", messageHandle);
      entry.deferred.reject(errorHandle);
    } finally {
      kindHandle.dispose();
      messageHandle.dispose();
      errorHandle.dispose();
    }
  }
}
