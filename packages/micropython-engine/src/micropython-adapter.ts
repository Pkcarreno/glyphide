import {
  DEFAULT_MAX_FETCH_RESPONSE_BYTES,
  MAX_MAX_FETCH_RESPONSE_BYTES,
  MIN_MAX_FETCH_RESPONSE_BYTES,
} from "@glyphide/network-policy/constants";
import {
  DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
  EngineMethod,
  MAX_OUTPUT_MEMORY_BYTES,
  RpcErrorCode,
} from "@glyphide/rpc-protocol/constants";
import { isHostToEngineRequest } from "@glyphide/rpc-protocol/guards";
import { OutputBatchWriter } from "@glyphide/rpc-protocol/output-batch";
import type {
  EngineInitParams,
  EngineRunParams,
  JsonRpcFailResponse,
  JsonRpcId,
  JsonRpcMessage,
  JsonRpcOkResponse,
} from "@glyphide/rpc-protocol/types";
import type { MicroPythonInstance } from "@micropython/micropython-webassembly-pyscript/micropython.mjs";
import { loadMicroPython } from "@micropython/micropython-webassembly-pyscript/micropython.mjs";
import wasmUrl from "@micropython/micropython-webassembly-pyscript/micropython.wasm?url";
import { installHttpClient } from "./http-client.ts";
import { isolateJsBridge, isolateJsBridgeRoot } from "./js-bridge-isolation.ts";
import type { MicropythonEngineConfig } from "./types.ts";
import { defaultCapabilities } from "./types.ts";

const BATCH_FLUSH_BYTE_THRESHOLD = 64 * 1024;
const BATCH_FLUSH_INTERVAL_MS = 16;
const BATCH_CLOCK_CHECK_STRIDE = 32;
const DEFAULT_MEMORY_LIMIT_BYTES = 50 * 1024 * 1024;
const MAX_MEMORY_LIMIT_BYTES = 1024 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 2_147_483_647;

type ResolvedMicropythonConfig = Required<
  Omit<MicropythonEngineConfig, "allowPrivateNetwork">
>;

function applyOptionalInitParam<K extends keyof ResolvedMicropythonConfig>(
  target: ResolvedMicropythonConfig,
  params: EngineInitParams,
  key: K
): void {
  if (!Object.hasOwn(params, key)) {
    return;
  }
  const value: unknown = Reflect.get(params, key);
  if (value !== undefined) {
    target[key] = value as ResolvedMicropythonConfig[K];
  }
}

function validateResolvedConfig(config: ResolvedMicropythonConfig): void {
  if (
    typeof config.timeout !== "number" ||
    !Number.isFinite(config.timeout) ||
    config.timeout <= 0 ||
    config.timeout > MAX_TIMEOUT_MS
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
    config.memoryLimit <= 0 ||
    config.memoryLimit > MAX_MEMORY_LIMIT_BYTES
  ) {
    throw new Error("Invalid memory limit");
  }
}

function resolveNextConfig(
  baseConfig: ResolvedMicropythonConfig,
  params?: EngineInitParams
): ResolvedMicropythonConfig {
  const nextConfig: ResolvedMicropythonConfig = { ...baseConfig };
  if (params) {
    applyOptionalInitParam(nextConfig, params, "timeout");
    applyOptionalInitParam(nextConfig, params, "maxOutputMemory");
    applyOptionalInitParam(nextConfig, params, "memoryLimit");
    applyOptionalInitParam(nextConfig, params, "maxFetchResponseBytes");
  }
  validateResolvedConfig(nextConfig);
  return nextConfig;
}

const resolvedWasmUrl =
  typeof process !== "undefined" &&
  process?.env?.VITEST &&
  wasmUrl.startsWith("/@fs")
    ? wasmUrl.replace("/@fs", "")
    : wasmUrl;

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

/**
 * Micropython engine that responds to RPC protocol messages.
 * Integrates micropython to execute Python code safely in the browser.
 */
export class MicropythonEngineAdapter {
  readonly id = defaultCapabilities.id;
  readonly #allowPrivateNetwork: boolean;
  #config: ResolvedMicropythonConfig;
  #mp: MicroPythonInstance | null = null;
  #sendResponse: ResponseSender;
  #onNotification: NotificationHandler;
  readonly #outputBatchWriter = new OutputBatchWriter();
  #batchStartTimeMs: number | null = null;
  #lastBatchFlushTimeMs: number | null = null;
  #emitsSinceClockCheck = 0;

  constructor(config: MicropythonEngineConfig = {}) {
    this.#allowPrivateNetwork = config.allowPrivateNetwork === true;
    this.#config = {
      maxFetchResponseBytes:
        config.maxFetchResponseBytes ?? DEFAULT_MAX_FETCH_RESPONSE_BYTES,
      maxOutputMemory:
        config.maxOutputMemory ?? DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
      memoryLimit: config.memoryLimit ?? DEFAULT_MEMORY_LIMIT_BYTES,
      timeout: config.timeout ?? DEFAULT_TIMEOUT_MS,
    };
    this.#sendResponse = () => {
      throw new Error("Response sender not configured");
    };
    this.#onNotification = () => {
      /* noop */
    };
  }

  setup(
    sendResponse: ResponseSender,
    onNotification: NotificationHandler
  ): void {
    this.#sendResponse = sendResponse;
    this.#onNotification = onNotification;
  }

  dispose(): void {
    this.#resetOutputBatch();
    this.#mp = null;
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

  // micropython.wasm exposes no periodic VM interrupt hook during runPython,
  // so time-based flushing can run only on stdout/stderr emits and run end.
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
        break;
    }
  }

  async #handleInit(id: JsonRpcId, params?: EngineInitParams): Promise<void> {
    try {
      const nextConfig = resolveNextConfig(this.#config, params);

      await this.#initializeEngine(nextConfig);
      this.#config = nextConfig;

      this.#sendResponse({
        id,
        jsonrpc: "2.0",
        result: {
          maxFetchResponseBytes: this.#config.maxFetchResponseBytes,
          maxOutputMemory: this.#config.maxOutputMemory,
          memoryLimit: this.#config.memoryLimit,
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

  async #initializeEngine(
    config: ResolvedMicropythonConfig = this.#config
  ): Promise<void> {
    this.dispose();

    const mp = await loadMicroPython({
      heapsize: config.memoryLimit,
      stderr: (text: string) => {
        this.#outputBatchWriter.appendPlainText("stderr", text);
        this.#maybeFlushOutputBatch();
      },
      stdout: (text: string) => {
        this.#outputBatchWriter.appendPlainText("stdout", text);
        this.#maybeFlushOutputBatch();
      },
      url: resolvedWasmUrl,
    });

    try {
      installHttpClient(mp, {
        allowPrivateNetwork: this.#allowPrivateNetwork,
        maxFetchResponseBytes: config.maxFetchResponseBytes,
        timeoutMs: config.timeout,
      });
      isolateJsBridge(mp);
      this.#mp = mp;
    } catch (error) {
      try {
        isolateJsBridgeRoot();
      } catch {
        // Best-effort bridge cleanup when runtime initialization already failed.
      }
      this.dispose();
      throw error;
    }
  }

  #handleRun(id: JsonRpcId, params?: Partial<EngineRunParams>): void {
    if (!this.#mp) {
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

    const code = params?.code ?? "";

    try {
      this.#mp.runPython(code);

      this.#flushOutputBatch();
      this.#sendResponse({
        id,
        jsonrpc: "2.0",
        result: { executed: true, value: "undefined" },
      });
    } catch (error) {
      this.#flushOutputBatch();
      this.#sendResponse({
        error: {
          code: RpcErrorCode.InternalError,
          message: `Execution failed: ${error instanceof Error ? error.message : String(error)}`,
        },
        id,
        jsonrpc: "2.0",
      });
    }
  }

  async #handleReset(id: JsonRpcId): Promise<void> {
    if (!this.#mp) {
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
      await this.#initializeEngine();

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
}
