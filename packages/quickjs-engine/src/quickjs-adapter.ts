import "./symbol-dispose-polyfill.ts";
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
import type { Deferred, JSValueHandle } from "quickjs-wasi";
import { JSException, QuickJS } from "quickjs-wasi";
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
import {
  loadQuickJSWasmModule,
  preloadQuickJSWasmModule,
} from "./wasm-loader.ts";
import { buildWebApisPreludeSource } from "./web-apis-prelude.ts";

const BATCH_FLUSH_BYTE_THRESHOLD = 64 * 1024;
const BATCH_FLUSH_INTERVAL_MS = 16;
const BATCH_CLOCK_CHECK_STRIDE = 32;
const MIN_CLAMPED_TIMER_DELAY_MS = 4;
const MAX_UNCLAMPED_NESTING_DEPTH = 5;
const MAX_HOST_TIMER_DELAY_MS = 2_147_483_647;
const DEFAULT_QUICKJS_MAX_STACK_BYTES = 256 * 1024;
const WASI_ERRNO_SUCCESS = 0;
const WASI_ERRNO_NOSYS = 52;
const WASI_CLOCK_REALTIME = 0;
const WASI_CLOCK_MONOTONIC = 1;
const NS_PER_MS = 1_000_000;
const NS_PER_MS_BIGINT = 1_000_000n;
const DATA_PROPERTY_DESCRIPTOR = {
  configurable: true,
  enumerable: true,
  writable: true,
} as const;

type ResolvedQuickJSConfig = Required<
  Omit<QuickJSEngineConfig, "allowPrivateNetwork">
>;

interface ActiveTimerEntry {
  callbackHandle: JSValueHandle;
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
  deferred: Deferred;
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

interface ActiveRunState {
  deadlineMs: number;
  deadlineTimerId: ReturnType<typeof setTimeout> | null;
  generation: number;
  id: JsonRpcId;
  returnValue: unknown;
  timeoutMs: number;
}

interface PendingUnhandledRejectionEntry {
  promiseHandle: JSValueHandle;
  reasonHandle: JSValueHandle;
}

interface GuestRuntimeHooks {
  createNullObject: JSValueHandle;
  reportError: JSValueHandle;
  reportUnhandledRejection: JSValueHandle;
}

type NotificationHandler = (
  method: string,
  params?: object,
  transfer?: Transferable[]
) => void;
type ResponseSender = (
  response: JsonRpcOkResponse | JsonRpcFailResponse
) => void;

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
  bodyKind: string,
  bodyPayloadHandle: JSValueHandle | undefined
): BodyInit | undefined {
  if (bodyKind === "text" && bodyPayloadHandle) {
    return bodyPayloadHandle.toString();
  }
  if (bodyKind === "bytes") {
    if (!bodyPayloadHandle || bodyPayloadHandle.isUndefined) {
      return new Uint8Array(0);
    }
    return readGuestArrayBufferCopy(bodyPayloadHandle);
  }
  return undefined;
}

function buildFetchPayloadHandle(
  vm: QuickJS,
  createNullObject: () => JSValueHandle,
  outcome: Extract<FetchSettlementOutcome, { ok: true }>
): JSValueHandle {
  // Null-prototype handle avoids guest Object.prototype setters or getters.
  const payloadHandle = createNullObject();
  const headersJsonHandle = vm.newString(JSON.stringify(outcome.headers));
  const statusHandle = vm.newNumber(outcome.status);
  const statusTextHandle = vm.newString(outcome.statusText);
  const urlHandle = vm.newString(outcome.url);
  const typeHandle = vm.newString(outcome.type);

  try {
    vm.defineProp(
      payloadHandle,
      "status",
      statusHandle,
      DATA_PROPERTY_DESCRIPTOR
    );
    vm.defineProp(
      payloadHandle,
      "statusText",
      statusTextHandle,
      DATA_PROPERTY_DESCRIPTOR
    );
    vm.defineProp(payloadHandle, "url", urlHandle, DATA_PROPERTY_DESCRIPTOR);
    vm.defineProp(
      payloadHandle,
      "redirected",
      outcome.redirected ? vm.true : vm.false,
      DATA_PROPERTY_DESCRIPTOR
    );
    vm.defineProp(payloadHandle, "type", typeHandle, DATA_PROPERTY_DESCRIPTOR);
    vm.defineProp(
      payloadHandle,
      "headersJson",
      headersJsonHandle,
      DATA_PROPERTY_DESCRIPTOR
    );

    if (outcome.bodyBytes.byteLength > 0) {
      const bodyHandle = vm.newArrayBuffer(
        toExactArrayBuffer(outcome.bodyBytes)
      );
      try {
        vm.defineProp(
          payloadHandle,
          "body",
          bodyHandle,
          DATA_PROPERTY_DESCRIPTOR
        );
      } finally {
        bodyHandle.dispose();
      }
    }

    return payloadHandle;
  } catch (error) {
    payloadHandle.dispose();
    throw error;
  } finally {
    headersJsonHandle.dispose();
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

function formatThrownError(error: unknown): string {
  if (error instanceof JSException) {
    if (!(error.handle.disposed || error.handle.isObject)) {
      return error.handle.toString();
    }
    const name = error.name || "Error";
    const message = error.message || "";
    return message ? `${name}: ${message}` : name;
  }
  return error instanceof Error ? error.message : String(error);
}

function formatErrorHandle(vm: QuickJS, errorHandle: JSValueHandle): string {
  if (!(errorHandle.disposed || errorHandle.isObject)) {
    return errorHandle.toString();
  }
  const errorVal: unknown = vm.dump(errorHandle);
  if (typeof errorVal === "object" && errorVal !== null) {
    const record = errorVal as Record<string, unknown>;
    const name = record.name || "Error";
    const message = record.message || JSON.stringify(errorVal);
    return `${String(name)}: ${String(message)}`;
  }
  return String(errorVal);
}

function disposeException(error: unknown): void {
  if (error instanceof JSException) {
    error.dispose();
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
  if (!(entry.isExecuting || entry.callbackHandle.disposed)) {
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

function getMonotonicTimeMs(): number {
  return typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function getWallAnchoredMonotonicMs(): number {
  return typeof performance !== "undefined" &&
    typeof performance.timeOrigin === "number" &&
    Number.isFinite(performance.timeOrigin)
    ? performance.timeOrigin + performance.now()
    : Date.now();
}

function millisecondsToNanosecondsBigInt(ms: number): bigint {
  const integerMs = Math.trunc(ms);
  const fractionalNs = Math.round((ms - integerMs) * NS_PER_MS);
  return BigInt(integerMs) * NS_PER_MS_BIGINT + BigInt(fractionalNs);
}

function decodePrimitiveArgs(
  tags: string,
  valueHandles: JSValueHandle[]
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
        values.push(handle.toNumber());
        argIndex += 1;
        break;
      }
      case "s": {
        const handle = valueHandles[argIndex];
        if (!handle) {
          return null;
        }
        values.push(handle.toString());
        argIndex += 1;
        break;
      }
      case "b": {
        const handle = valueHandles[argIndex];
        if (!handle) {
          return null;
        }
        values.push(BigInt(handle.toString()));
        argIndex += 1;
        break;
      }
      default:
        return null;
    }
  }

  return values;
}

function isVmUsable(vm: QuickJS): boolean {
  try {
    vm._getExports().qjs_get_allocated_size();
    return true;
  } catch {
    return false;
  }
}

/**
 * Starts loading the QuickJS WebAssembly module in the background.
 * Ignores errors here so subsequent `INIT` calls retry and report them over RPC.
 */
export function preloadQuickJSModule(): void {
  preloadQuickJSWasmModule();
}

/**
 * QuickJS engine that responds to RPC protocol messages.
 * Integrates `quickjs-wasi` (QuickJS-NG) to execute arbitrary code safely.
 */
export class QuickJSEngineAdapter {
  readonly id = defaultCapabilities.id;
  readonly #allowPrivateNetwork: boolean;
  #config: ResolvedQuickJSConfig;
  #vm: QuickJS | null = null;
  #wasmModule: WebAssembly.Module | null = null;
  #sendResponse: ResponseSender;
  #onNotification: NotificationHandler;
  readonly #outputBatchWriter = new OutputBatchWriter();
  #batchStartTimeMs: number | null = null;
  #lastBatchFlushTimeMs: number | null = null;
  #emitsSinceClockCheck = 0;
  #contextGeneration = 0;
  #lastMonotonicClockMs = 0;
  readonly #activeTimers = new Map<number, ActiveTimerEntry>();
  readonly #activeFetches = new Map<number, ActiveFetchEntry>();
  readonly #pendingUnhandledRejections = new Map<
    number,
    PendingUnhandledRejectionEntry
  >();
  #ephemeralHostReturnHandles: JSValueHandle[] = [];
  #nextTimerId = 1;
  #currentTimerNestingLevel = 0;
  #activeRun: ActiveRunState | null = null;
  #activeInterruptDeadlineMs: number | null = null;
  #onActiveInterrupt: (() => void) | null = null;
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
    this.#wasmModule = null;
    this.#contextGeneration += 1;
    this.#clearActiveRun();
    this.#disarmInterruptDeadline();
    this.#cancelAllAsyncWork();
    this.#disposePendingUnhandledRejections();
    this.#flushEphemeralHostReturns();
    this.#disposeRuntimeHooks();
    this.#resetOutputBatch();
    this.#disposeVmInstance();
  }

  #disposeVmInstance(): void {
    const vm = this.#vm;
    this.#vm = null;
    if (vm) {
      try {
        vm.dispose();
      } catch {
        // An escaped WebAssembly trap may already have disposed the VM.
      }
    }
  }

  #syncVmUsability(): void {
    if (this.#vm && !isVmUsable(this.#vm)) {
      this.#disposeVmInstance();
    }
  }

  #trackHostReturn(handle: JSValueHandle): JSValueHandle {
    this.#ephemeralHostReturnHandles.push(handle);
    return handle;
  }

  #flushEphemeralHostReturns(): void {
    if (this.#ephemeralHostReturnHandles.length === 0) {
      return;
    }
    const handles = this.#ephemeralHostReturnHandles;
    this.#ephemeralHostReturnHandles = [];
    for (const handle of handles) {
      if (!handle.disposed) {
        handle.dispose();
      }
    }
  }

  #disposePendingUnhandledRejections(): void {
    const entries = Array.from(this.#pendingUnhandledRejections.values());
    this.#pendingUnhandledRejections.clear();
    for (const entry of entries) {
      if (!entry.reasonHandle.disposed) {
        entry.reasonHandle.dispose();
      }
      if (!entry.promiseHandle.disposed) {
        entry.promiseHandle.dispose();
      }
    }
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
        void this.#handleInit(message.id, message.params);
        break;
      case EngineMethod.Run:
        this.#handleRun(message.id, message.params);
        break;
      case EngineMethod.Reset:
        void this.#handleReset(message.id);
        break;
      default:
        // Ignore unknown methods
        break;
    }
  }

  async #handleInit(id: JsonRpcId, params?: EngineInitParams): Promise<void> {
    let nextConfig: ResolvedQuickJSConfig;
    try {
      nextConfig = resolveNextConfig(this.#config, params);
    } catch (error) {
      this.#sendResponse({
        error: {
          code: RpcErrorCode.ServerError,
          message: `Init failed: ${error instanceof Error ? error.message : String(error)}`,
        },
        id,
        jsonrpc: "2.0",
      });
      return;
    }

    const initGeneration = this.#contextGeneration + 1;
    this.#contextGeneration = initGeneration;

    try {
      const wasmModule = await loadQuickJSWasmModule();
      if (initGeneration !== this.#contextGeneration) {
        return;
      }

      this.#rejectActiveRun("A new init stopped the active run.");
      this.#disarmInterruptDeadline();
      this.#cancelAllAsyncWork();
      this.#disposePendingUnhandledRejections();
      this.#flushEphemeralHostReturns();
      this.#disposeRuntimeHooks();
      this.#resetOutputBatch();
      this.#disposeVmInstance();

      this.#config = nextConfig;
      this.#wasmModule = wasmModule;
      const initialized = await this.#initializeVm(wasmModule, initGeneration);
      if (!initialized) {
        return;
      }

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
      if (initGeneration !== this.#contextGeneration) {
        return;
      }
      this.#disposeVmInstance();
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
    this.#disposePendingUnhandledRejections();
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
    if (!(this.#vm && isVmUsable(this.#vm))) {
      this.#syncVmUsability();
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
      let resultHandle: JSValueHandle;
      try {
        resultHandle = this.#vm.evalCode(params?.code ?? "");
      } catch (error) {
        const errorMsg = wasInterruptedByDeadline
          ? "InternalError: interrupted"
          : formatThrownError(error);
        disposeException(error);
        this.#syncVmUsability();
        this.#failSyncRun(id, errorMsg);
        return;
      }

      if (wasInterruptedByDeadline) {
        resultHandle.dispose();
        this.#failSyncRun(id, "InternalError: interrupted");
        return;
      }

      valueMsg = this.#safeDump(resultHandle);
      resultHandle.dispose();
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
      disposeException(error);
      this.#syncVmUsability();
      this.#failSyncRun(
        id,
        `Execution failed: ${error instanceof Error ? error.message : String(error)}`
      );
      return;
    } finally {
      this.#disarmInterruptDeadline();
      this.#flushEphemeralHostReturns();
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
   * Resets the execution context by disposing the current VM and creating a
   * fresh VM from the cached `WebAssembly.Module` with all preludes re-injected.
   *
   * @param id - JSON-RPC request ID for the response.
   */
  async #handleReset(id: JsonRpcId): Promise<void> {
    if (!this.#wasmModule) {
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

    const resetGeneration = this.#contextGeneration + 1;
    this.#contextGeneration = resetGeneration;
    this.#rejectActiveRun("A reset stopped the active run.");
    this.#disarmInterruptDeadline();
    this.#cancelAllAsyncWork();
    this.#disposePendingUnhandledRejections();
    this.#flushEphemeralHostReturns();
    this.#disposeRuntimeHooks();
    this.#resetOutputBatch();
    this.#disposeVmInstance();

    try {
      const initialized = await this.#initializeVm(
        this.#wasmModule,
        resetGeneration
      );
      if (!initialized) {
        return;
      }

      this.#sendResponse({
        id,
        jsonrpc: "2.0",
        result: { reset: true },
      });
    } catch (error) {
      if (resetGeneration !== this.#contextGeneration) {
        return;
      }
      this.#disposeVmInstance();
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

  async #initializeVm(
    wasmModule: WebAssembly.Module,
    generation: number
  ): Promise<boolean> {
    this.#nextTimerId = 1;
    this.#currentTimerNestingLevel = 0;
    this.#lastMonotonicClockMs = 0;

    const vm = await QuickJS.create({
      interruptHandler: () => {
        if (
          this.#activeInterruptDeadlineMs !== null &&
          Date.now() >= this.#activeInterruptDeadlineMs
        ) {
          this.#onActiveInterrupt?.();
          return true;
        }
        this.#flushPendingOutputBatchIfDue();
        return false;
      },
      maxStackSize: DEFAULT_QUICKJS_MAX_STACK_BYTES,
      ...(this.#config.memoryLimit > 0
        ? { memoryLimit: this.#config.memoryLimit }
        : {}),
      onUnhandledRejection: (promise, reason, isHandled) => {
        this.#handleUnhandledRejection(promise, reason, isHandled);
      },
      wasi: (memory) => ({
        clock_time_get: (
          clockId: number,
          _precision: bigint,
          resultPtr: number
        ): number => {
          if (clockId === WASI_CLOCK_REALTIME) {
            new DataView(memory.buffer).setBigUint64(
              resultPtr,
              BigInt(Date.now()) * NS_PER_MS_BIGINT,
              true
            );
            return WASI_ERRNO_SUCCESS;
          }
          if (clockId === WASI_CLOCK_MONOTONIC) {
            const rawMs = getWallAnchoredMonotonicMs();
            if (rawMs > this.#lastMonotonicClockMs) {
              this.#lastMonotonicClockMs = rawMs;
            }
            new DataView(memory.buffer).setBigUint64(
              resultPtr,
              millisecondsToNanosecondsBigInt(this.#lastMonotonicClockMs),
              true
            );
            return WASI_ERRNO_SUCCESS;
          }
          return WASI_ERRNO_NOSYS;
        },
      }),
      wasm: wasmModule,
    });

    if (generation !== this.#contextGeneration) {
      vm.dispose();
      return false;
    }

    this.#vm = vm;
    this.#injectConsole();
    this.#injectWebApis();
    return true;
  }

  #handleUnhandledRejection(
    promise: JSValueHandle,
    reason: JSValueHandle,
    isHandled: boolean
  ): void {
    const id = promise.identity;
    const existing = this.#pendingUnhandledRejections.get(id);
    if (existing) {
      if (!existing.reasonHandle.disposed) {
        existing.reasonHandle.dispose();
      }
      if (!existing.promiseHandle.disposed) {
        existing.promiseHandle.dispose();
      }
      this.#pendingUnhandledRejections.delete(id);
    }
    if (isHandled) {
      return;
    }
    // Retain the Promise handle until flush so QuickJS refcounting cannot free
    // it and reuse `promise.identity` for a later handled Promise in the same turn.
    this.#pendingUnhandledRejections.set(id, {
      promiseHandle: promise.dup(),
      reasonHandle: reason.dup(),
    });
  }

  #createNullObject(): JSValueHandle {
    if (
      !(
        this.#vm &&
        this.#runtimeHooks &&
        !this.#runtimeHooks.createNullObject.disposed
      )
    ) {
      throw new Error("Null-object prelude hook is unavailable.");
    }
    return this.#vm.callFunction(
      this.#runtimeHooks.createNullObject,
      this.#vm.undefined
    );
  }

  #armDeadlineInterrupt(deadlineMs: number, onInterrupt: () => void): void {
    this.#activeInterruptDeadlineMs = deadlineMs;
    this.#onActiveInterrupt = onInterrupt;
  }

  #disarmInterruptDeadline(): void {
    this.#activeInterruptDeadlineMs = null;
    this.#onActiveInterrupt = null;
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
    this.#disposePendingUnhandledRejections();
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
    }
  }

  #disposeRuntimeHooks(): void {
    if (!this.#runtimeHooks) {
      return;
    }
    const { createNullObject, reportError, reportUnhandledRejection } =
      this.#runtimeHooks;
    if (!createNullObject.disposed) {
      createNullObject.dispose();
    }
    if (!reportError.disposed) {
      reportError.dispose();
    }
    if (!reportUnhandledRejection.disposed) {
      reportUnhandledRejection.dispose();
    }
    this.#runtimeHooks = null;
  }

  #reportGuestError(errorHandle: JSValueHandle): void {
    if (!this.#vm) {
      return;
    }
    if (this.#runtimeHooks && !this.#runtimeHooks.reportError.disposed) {
      try {
        this.#vm
          .callFunction(
            this.#runtimeHooks.reportError,
            this.#vm.undefined,
            errorHandle
          )
          .dispose();
        return;
      } catch (error) {
        disposeException(error);
      }
    }
    const message = formatErrorHandle(this.#vm, errorHandle);
    this.#outputBatchWriter.appendPrimitiveTokens("error", [message]);
    this.#maybeFlushOutputBatch();
  }

  #reportUnhandledRejection(reasonHandle: JSValueHandle): void {
    if (!this.#vm) {
      return;
    }
    if (
      this.#runtimeHooks &&
      !this.#runtimeHooks.reportUnhandledRejection.disposed
    ) {
      try {
        this.#vm
          .callFunction(
            this.#runtimeHooks.reportUnhandledRejection,
            this.#vm.undefined,
            reasonHandle
          )
          .dispose();
        return;
      } catch (error) {
        disposeException(error);
      }
    }
    const message = formatErrorHandle(this.#vm, reasonHandle);
    this.#outputBatchWriter.appendPrimitiveTokens("error", [
      "Uncaught (in promise):",
      message,
    ]);
    this.#maybeFlushOutputBatch();
  }

  #flushUnhandledRejections(): void {
    if (this.#pendingUnhandledRejections.size === 0) {
      return;
    }
    const pending = Array.from(this.#pendingUnhandledRejections.values());
    this.#pendingUnhandledRejections.clear();
    for (const entry of pending) {
      try {
        if (this.#vm && !entry.reasonHandle.disposed) {
          this.#reportUnhandledRejection(entry.reasonHandle);
        }
      } finally {
        if (!entry.reasonHandle.disposed) {
          entry.reasonHandle.dispose();
        }
        if (!entry.promiseHandle.disposed) {
          entry.promiseHandle.dispose();
        }
      }
    }
  }

  #drainMicrotasksUnderInterrupt(
    generation: number,
    wasInterrupted: () => boolean
  ): "ok" | "timeout" {
    while (
      generation === this.#contextGeneration &&
      this.#vm &&
      isVmUsable(this.#vm) &&
      this.#vm.hasPendingJob()
    ) {
      try {
        this.#vm.executePendingJobs();
        break;
      } catch (error) {
        if (wasInterrupted()) {
          disposeException(error);
          return "timeout";
        }
        if (error instanceof JSException) {
          this.#reportGuestError(error.handle);
          error.dispose();
        } else {
          this.#syncVmUsability();
          throw error;
        }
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

  #handleTimerCallError(
    entry: ActiveTimerEntry,
    error: unknown,
    wasInterruptedByDeadline: boolean
  ): boolean {
    if (entry.generation !== this.#contextGeneration) {
      disposeException(error);
      return false;
    }
    if (wasInterruptedByDeadline) {
      disposeException(error);
      this.#failActiveRunWithTimeout("InternalError: interrupted");
      return false;
    }
    if (error instanceof JSException) {
      this.#reportGuestError(error.handle);
      error.dispose();
      return true;
    }
    this.#syncVmUsability();
    throw error;
  }

  #executeTimerCall(
    vm: QuickJS,
    entry: ActiveTimerEntry,
    wasInterrupted: () => boolean
  ): boolean {
    try {
      vm.callFunction(entry.callbackHandle, vm.global).dispose();
      return entry.generation === this.#contextGeneration && !wasInterrupted();
    } catch (error) {
      return this.#handleTimerCallError(entry, error, wasInterrupted());
    }
  }

  #invokeTimerCallback(entry: ActiveTimerEntry): void {
    if (
      entry.generation !== this.#contextGeneration ||
      entry.isCleared ||
      !(this.#vm && isVmUsable(this.#vm))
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
      const shouldContinue = this.#executeTimerCall(
        this.#vm,
        entry,
        () => wasInterruptedByDeadline
      );
      if (!shouldContinue) {
        if (
          entry.generation === this.#contextGeneration &&
          wasInterruptedByDeadline &&
          this.#activeRun !== null
        ) {
          this.#failActiveRunWithTimeout("InternalError: interrupted");
        }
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
      disposeException(error);
      this.#syncVmUsability();
      if (entry.generation === this.#contextGeneration) {
        const message = error instanceof Error ? error.message : String(error);
        this.#outputBatchWriter.appendPrimitiveTokens("error", [message]);
        this.#flushOutputBatch();
      }
    } finally {
      this.#currentTimerNestingLevel = previousNestingLevel;
      this.#disarmInterruptDeadline();
      this.#flushEphemeralHostReturns();
      entry.isExecuting = false;
      if (entry.isCleared && !entry.callbackHandle.disposed) {
        entry.callbackHandle.dispose();
      }
      this.#settleActiveRunIfIdle();
    }
  }

  /**
   * Safely serializes a JSValueHandle to a native JS value.
   * Promises are never dumped directly because `quickjs-wasi` cannot traverse
   * WASM-backed Promise internals safely.
   */
  #safeDump(handle: JSValueHandle): unknown {
    if (!this.#vm || handle.isPromise) {
      return;
    }
    return this.#vm.dump(handle);
  }

  #injectConsole(): void {
    if (!this.#vm) {
      return;
    }
    const vm = this.#vm;

    const emitPrimitivesHandle = vm.newFunction(
      "__glyphide_emit_primitives__",
      (methodHandle, tagsHandle, ...valueHandles) => {
        this.#flushEphemeralHostReturns();
        if (!(methodHandle && tagsHandle)) {
          return vm.undefined;
        }
        const method = methodHandle.toString();
        const tags = tagsHandle.toString();
        const values = decodePrimitiveArgs(tags, valueHandles);
        if (values === null) {
          return vm.undefined;
        }
        this.#outputBatchWriter.appendPrimitiveTokens(method, values);
        this.#maybeFlushOutputBatch();
        return vm.undefined;
      }
    );

    const emitJsonHandle = vm.newFunction(
      "__glyphide_emit_json__",
      (methodHandle, jsonHandle) => {
        this.#flushEphemeralHostReturns();
        if (!(methodHandle && jsonHandle)) {
          return vm.undefined;
        }
        const method = methodHandle.toString();
        const json = jsonHandle.toString();
        this.#outputBatchWriter.appendRawJsonTokens(method, json);
        this.#maybeFlushOutputBatch();
        return vm.undefined;
      }
    );

    vm.setProp(vm.global, "__glyphide_emit_primitives__", emitPrimitivesHandle);
    vm.setProp(vm.global, "__glyphide_emit_json__", emitJsonHandle);
    emitPrimitivesHandle.dispose();
    emitJsonHandle.dispose();

    // consoleAstSource captures and deletes both global emit bindings immediately.
    try {
      vm.evalCode(consoleAstSource).dispose();
    } catch (error) {
      disposeException(error);
    } finally {
      this.#flushEphemeralHostReturns();
    }
  }

  #injectWebApis(): void {
    if (!this.#vm) {
      return;
    }
    const vm = this.#vm;

    const scheduleTimerHandle = vm.newFunction(
      "__glyphide_schedule_timer__",
      (callbackHandle, delayHandle, isIntervalHandle) => {
        this.#flushEphemeralHostReturns();
        if (!callbackHandle?.isFunction) {
          return this.#trackHostReturn(vm.newNumber(-1));
        }
        if (this.#activeTimers.size >= this.#config.maxTimers) {
          return this.#trackHostReturn(vm.newNumber(-1));
        }

        const rawDelay = delayHandle ? delayHandle.toNumber() : 0;
        const isInterval = isIntervalHandle?.toBoolean() === true;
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
        return this.#trackHostReturn(vm.newNumber(timerId));
      }
    );

    const clearTimerHandle = vm.newFunction(
      "__glyphide_clear_timer__",
      (timerIdHandle) => {
        this.#flushEphemeralHostReturns();
        if (timerIdHandle) {
          this.#clearTimerById(timerIdHandle.toNumber());
        }
        return vm.undefined;
      }
    );

    const setTimerReferencedHandle = vm.newFunction(
      "__glyphide_set_timer_ref__",
      (timerIdHandle, isReferencedHandle) => {
        this.#flushEphemeralHostReturns();
        if (!timerIdHandle) {
          return vm.undefined;
        }
        const timerId = timerIdHandle.toNumber();
        const isReferenced = isReferencedHandle?.toBoolean() === true;
        const entry = this.#activeTimers.get(timerId);
        if (entry) {
          entry.isReferenced = isReferenced;
        }
        return vm.undefined;
      }
    );

    const abortFetchHandle = vm.newFunction(
      "__glyphide_abort_fetch__",
      (requestIdHandle) => {
        this.#flushEphemeralHostReturns();
        if (!requestIdHandle) {
          return vm.undefined;
        }
        const requestId = requestIdHandle.toNumber();
        const entry = this.#activeFetches.get(requestId);
        if (!entry || entry.isSettled) {
          return vm.undefined;
        }
        // Abort listener settles asynchronously via queueMicrotask to avoid
        // re-entering QuickJS while guest code is still on the WASM stack.
        entry.controller.abort();
        return vm.undefined;
      }
    );

    const fetchHandle = vm.newFunction(
      "__glyphide_fetch__",
      (
        requestIdHandle,
        urlHandle,
        methodHandle,
        headersJsonHandle,
        bodyKindHandle,
        bodyPayloadHandle
      ) => {
        this.#flushEphemeralHostReturns();
        const requestId = requestIdHandle ? requestIdHandle.toNumber() : 0;
        const url = urlHandle ? urlHandle.toString() : "";
        const method = methodHandle ? methodHandle.toString() : "GET";
        const headersJson = headersJsonHandle
          ? headersJsonHandle.toString()
          : "[]";
        const bodyKind = bodyKindHandle ? bodyKindHandle.toString() : "none";
        const body = decodeFetchRequestBody(bodyKind, bodyPayloadHandle);
        const headers = parseHeadersJson(headersJson);

        const deferred = vm.newPromise();
        // Prevent unhandled host rejections if the VM is disposed while fetch is in flight.
        deferred.settled.catch(() => {
          /* ignored */
        });
        const entry: ActiveFetchEntry = {
          controller: new AbortController(),
          deferred,
          generation: this.#contextGeneration,
          isSettled: false,
          requestId,
        };
        this.#activeFetches.set(requestId, entry);
        void this.#runHostFetch(entry, { body, headers, method, url });
        return this.#trackHostReturn(deferred.handle);
      }
    );

    vm.setProp(vm.global, "__glyphide_schedule_timer__", scheduleTimerHandle);
    vm.setProp(vm.global, "__glyphide_clear_timer__", clearTimerHandle);
    vm.setProp(
      vm.global,
      "__glyphide_set_timer_ref__",
      setTimerReferencedHandle
    );
    vm.setProp(vm.global, "__glyphide_abort_fetch__", abortFetchHandle);
    vm.setProp(vm.global, "__glyphide_fetch__", fetchHandle);
    scheduleTimerHandle.dispose();
    clearTimerHandle.dispose();
    setTimerReferencedHandle.dispose();
    abortFetchHandle.dispose();
    fetchHandle.dispose();

    registerUtilityHostBridges(vm, {
      createNullObject: () => this.#createNullObject(),
      flushEphemeralHostReturns: () => this.#flushEphemeralHostReturns(),
      trackHostReturn: (handle) => this.#trackHostReturn(handle),
    });

    let hooksHandle: JSValueHandle;
    try {
      hooksHandle = vm.evalCode(
        buildWebApisPreludeSource(this.#config.maxTimers)
      );
    } catch (error) {
      const message = formatThrownError(error);
      disposeException(error);
      throw new Error(`Web API prelude failed: ${message}`, { cause: error });
    } finally {
      this.#flushEphemeralHostReturns();
    }

    try {
      const createNullObject = hooksHandle.getProp("createNullObject");
      const reportError = hooksHandle.getProp("reportError");
      const reportUnhandledRejection = hooksHandle.getProp(
        "reportUnhandledRejection"
      );
      this.#runtimeHooks = {
        createNullObject,
        reportError,
        reportUnhandledRejection,
      };
    } finally {
      hooksHandle.dispose();
    }
  }

  #isFetchEntryActive(entry: ActiveFetchEntry): boolean {
    return !entry.isSettled && entry.generation === this.#contextGeneration;
  }

  #applyFetchOutcome(
    vm: QuickJS,
    entry: ActiveFetchEntry,
    outcome: FetchSettlementOutcome
  ): void {
    if (!outcome.ok) {
      this.#rejectFetchDeferred(entry, outcome);
      return;
    }
    try {
      const payloadHandle = buildFetchPayloadHandle(
        vm,
        () => this.#createNullObject(),
        outcome
      );
      try {
        entry.deferred.resolve(payloadHandle);
      } finally {
        payloadHandle.dispose();
      }
    } catch (error) {
      disposeException(error);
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
    if (
      !(this.#isFetchEntryActive(entry) && this.#vm && isVmUsable(this.#vm))
    ) {
      return;
    }

    entry.isSettled = true;
    this.#activeFetches.delete(entry.requestId);

    const deadlineMs = this.#activeRun
      ? this.#activeRun.deadlineMs
      : Date.now() + this.#config.timeout;
    if (this.#activeRun && Date.now() >= deadlineMs) {
      this.#failActiveRunWithTimeout();
      return;
    }

    let wasInterruptedByDeadline = false;
    this.#armDeadlineInterrupt(deadlineMs, () => {
      wasInterruptedByDeadline = true;
    });

    try {
      this.#applyFetchOutcome(this.#vm, entry, outcome);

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
      disposeException(error);
      this.#syncVmUsability();
      if (entry.generation === this.#contextGeneration) {
        const message = error instanceof Error ? error.message : String(error);
        this.#outputBatchWriter.appendPrimitiveTokens("error", [message]);
        this.#flushOutputBatch();
      }
    } finally {
      this.#disarmInterruptDeadline();
      this.#flushEphemeralHostReturns();
      this.#settleActiveRunIfIdle();
    }
  }

  #rejectFetchDeferred(
    entry: ActiveFetchEntry,
    outcome: Extract<FetchSettlementOutcome, { ok: false }>
  ): void {
    if (!this.#vm) {
      return;
    }
    const vm = this.#vm;
    const errorHandle = this.#createNullObject();
    const kindHandle = vm.newString(outcome.errorKind);
    const messageHandle = vm.newString(outcome.message);
    try {
      vm.defineProp(
        errorHandle,
        "errorKind",
        kindHandle,
        DATA_PROPERTY_DESCRIPTOR
      );
      vm.defineProp(
        errorHandle,
        "message",
        messageHandle,
        DATA_PROPERTY_DESCRIPTOR
      );
      entry.deferred.reject(errorHandle);
    } finally {
      kindHandle.dispose();
      messageHandle.dispose();
      errorHandle.dispose();
    }
  }
}
