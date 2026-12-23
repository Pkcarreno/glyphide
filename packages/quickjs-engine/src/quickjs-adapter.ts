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
import { buildWebApisPreludeSource } from "./web-apis-prelude.ts";

const BATCH_FLUSH_BYTE_THRESHOLD = 64 * 1024;
const BATCH_FLUSH_INTERVAL_MS = 16;
const BATCH_CLOCK_CHECK_STRIDE = 32;
const MIN_CLAMPED_TIMER_DELAY_MS = 4;
const MAX_UNCLAMPED_NESTING_DEPTH = 5;
const MAX_HOST_TIMER_DELAY_MS = 2_147_483_647;

interface ActiveTimerEntry {
  callbackHandle: QuickJSHandle;
  generation: number;
  hostTimerId: ReturnType<typeof setTimeout> | null;
  id: number;
  isCleared: boolean;
  isExecuting: boolean;
  isInterval: boolean;
  nestingLevel: number;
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

function resolveNextConfig(
  baseConfig: Required<QuickJSEngineConfig>,
  params?: EngineInitParams
): Required<QuickJSEngineConfig> {
  const nextConfig: Required<QuickJSEngineConfig> = { ...baseConfig };
  if (params) {
    if (params.timeout !== undefined) {
      nextConfig.timeout = params.timeout;
    }
    if (params.maxOutputMemory !== undefined) {
      nextConfig.maxOutputMemory = params.maxOutputMemory;
    }
    if (params.memoryLimit !== undefined) {
      nextConfig.memoryLimit = params.memoryLimit;
    }
    if (Object.hasOwn(params, "maxTimers")) {
      const rawMaxTimers: unknown = Reflect.get(params, "maxTimers");
      if (rawMaxTimers !== undefined) {
        nextConfig.maxTimers = rawMaxTimers as number;
      }
    }
  }

  if (
    typeof nextConfig.timeout !== "number" ||
    !Number.isFinite(nextConfig.timeout) ||
    nextConfig.timeout <= 0
  ) {
    throw new Error("Invalid timeout");
  }

  if (
    typeof nextConfig.maxOutputMemory !== "number" ||
    !Number.isFinite(nextConfig.maxOutputMemory) ||
    nextConfig.maxOutputMemory <= 0 ||
    nextConfig.maxOutputMemory > MAX_OUTPUT_MEMORY_BYTES
  ) {
    throw new Error("Invalid maxOutputMemory");
  }

  if (
    typeof nextConfig.maxTimers !== "number" ||
    !Number.isInteger(nextConfig.maxTimers) ||
    nextConfig.maxTimers < MIN_MAX_TIMERS ||
    nextConfig.maxTimers > MAX_MAX_TIMERS
  ) {
    throw new Error("Invalid maxTimers");
  }

  if (
    typeof nextConfig.memoryLimit !== "number" ||
    !Number.isFinite(nextConfig.memoryLimit) ||
    nextConfig.memoryLimit < 0 ||
    nextConfig.memoryLimit > 1024 * 1024 * 1024
  ) {
    // Max 1GB
    throw new Error("Invalid memory limit");
  }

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
  #config: Required<QuickJSEngineConfig>;
  #runtime: QuickJSRuntime | null = null;
  #context: QuickJSContext | null = null;
  #sendResponse: ResponseSender;
  #onNotification: NotificationHandler;
  readonly #outputBatchWriter = new OutputBatchWriter();
  #batchStartTimeMs: number | null = null;
  #emitsSinceClockCheck = 0;
  #contextGeneration = 0;
  readonly #activeTimers = new Map<number, ActiveTimerEntry>();
  #nextTimerId = 1;
  #currentTimerNestingLevel = 0;
  #activeRun: ActiveRunState | null = null;
  #runtimeHooks: GuestRuntimeHooks | null = null;

  constructor(config: QuickJSEngineConfig = {}) {
    this.#config = {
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

  #maybeFlushOutputBatch(): void {
    if (this.#outputBatchWriter.byteLength >= BATCH_FLUSH_BYTE_THRESHOLD) {
      this.#flushOutputBatch();
      return;
    }

    if (this.#batchStartTimeMs === null) {
      this.#batchStartTimeMs = getMonotonicTimeMs();
      this.#emitsSinceClockCheck = 0;
      return;
    }

    this.#emitsSinceClockCheck += 1;
    if (this.#emitsSinceClockCheck < BATCH_CLOCK_CHECK_STRIDE) {
      return;
    }

    this.#emitsSinceClockCheck = 0;
    if (
      getMonotonicTimeMs() - this.#batchStartTimeMs >=
      BATCH_FLUSH_INTERVAL_MS
    ) {
      this.#flushOutputBatch();
    }
  }

  #flushOutputBatch(): void {
    const batch = this.#outputBatchWriter.flush();
    this.#batchStartTimeMs = null;
    this.#emitsSinceClockCheck = 0;
    if (batch !== null) {
      this.#onNotification(EngineMethod.OutputBatch, batch, [batch.buffer]);
    }
  }

  #resetOutputBatch(): void {
    this.#outputBatchWriter.reset();
    this.#batchStartTimeMs = null;
    this.#emitsSinceClockCheck = 0;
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
    this.#nextTimerId = 1;
    this.#currentTimerNestingLevel = 0;
    this.#context = this.#runtime.newContext();
    this.#injectSecurityPrelude();
    this.#injectConsole();
    this.#injectWebApis();
    this.#injectFetch();
  }

  #armDeadlineInterrupt(deadlineMs: number, onInterrupt: () => void): void {
    this.#runtime?.setInterruptHandler(() => {
      if (Date.now() >= deadlineMs) {
        onInterrupt();
        return true;
      }
      return false;
    });
  }

  #hasActiveAsyncWork(): boolean {
    return this.#activeTimers.size > 0;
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
    const entries = Array.from(this.#activeTimers.values());
    this.#activeTimers.clear();
    for (const entry of entries) {
      stopTimerEntry(entry);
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

    ctx.setProp(ctx.global, "__glyphide_schedule_timer__", scheduleTimerHandle);
    ctx.setProp(ctx.global, "__glyphide_clear_timer__", clearTimerHandle);
    scheduleTimerHandle.dispose();
    clearTimerHandle.dispose();

    const result = ctx.evalCode(
      buildWebApisPreludeSource(this.#config.maxTimers)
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

  #injectFetch(): void {
    if (!this.#context) {
      return;
    }

    const ctx = this.#context;
    const fetchHandle = ctx.newFunction("fetch", (urlHandle, initHandle) => {
      const url = ctx.getString(urlHandle);

      const initObj =
        initHandle && ctx.typeof(initHandle) === "object"
          ? (ctx.dump(initHandle) as RequestInit)
          : undefined;

      const promise = ctx.newPromise();

      globalThis
        .fetch(url, initObj)
        .then(async (res) => {
          if (!(this.#context && this.#runtime)) {
            return; // Prevent memory access after dispose
          }
          const text = await res.text();
          const responseHandle = ctx.newObject();

          const okHandle = res.ok ? ctx.true : ctx.false;
          ctx.setProp(responseHandle, "ok", okHandle);

          const statusHandle = ctx.newNumber(res.status);
          ctx.setProp(responseHandle, "status", statusHandle);
          statusHandle.dispose();

          const jsonFn = ctx.newFunction("json", () => {
            const innerPromise = ctx.newPromise();
            try {
              const parsed = JSON.parse(text);
              const valHandle = ctx.evalCode(`(${JSON.stringify(parsed)})`);
              if (valHandle.error) {
                innerPromise.reject(valHandle.error);
                valHandle.error.dispose();
              } else {
                innerPromise.resolve(valHandle.value);
                valHandle.value.dispose();
              }
            } catch (e) {
              const errHandle = ctx.newString(String(e));
              innerPromise.reject(errHandle);
              errHandle.dispose();
            }
            this.#runtime?.executePendingJobs();
            this.#flushOutputBatch();
            return innerPromise.handle;
          });

          const textFn = ctx.newFunction("text", () => {
            const innerPromise = ctx.newPromise();
            const textHandle = ctx.newString(text);
            innerPromise.resolve(textHandle);
            textHandle.dispose();
            this.#runtime?.executePendingJobs();
            this.#flushOutputBatch();
            return innerPromise.handle;
          });

          this.#context.setProp(responseHandle, "json", jsonFn);
          this.#context.setProp(responseHandle, "text", textFn);

          promise.resolve(responseHandle);
          responseHandle.dispose();
          jsonFn.dispose();
          textFn.dispose();
          this.#runtime.executePendingJobs();
          this.#flushOutputBatch();
        })
        .catch((err) => {
          if (!(this.#context && this.#runtime)) {
            return;
          }
          const errHandle = this.#context.newString(err.message);
          promise.reject(errHandle);
          errHandle.dispose();
          this.#runtime.executePendingJobs();
          this.#flushOutputBatch();
        });

      return promise.handle;
    });

    ctx.setProp(ctx.global, "fetch", fetchHandle);
    fetchHandle.dispose();
  }
}
