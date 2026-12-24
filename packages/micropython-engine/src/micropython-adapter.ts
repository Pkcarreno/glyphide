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
import {
  captureHostApis,
  installHttpClient,
  restoreHostApis,
} from "./http-client.ts";
import type { MicropythonEngineConfig } from "./types.ts";
import { defaultCapabilities } from "./types.ts";

const BATCH_FLUSH_BYTE_THRESHOLD = 64 * 1024;
const BATCH_FLUSH_INTERVAL_MS = 16;
const BATCH_CLOCK_CHECK_STRIDE = 32;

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
  #config: Required<MicropythonEngineConfig>;
  #mp: MicroPythonInstance | null = null;
  #sendResponse: ResponseSender;
  #onNotification: NotificationHandler;
  readonly #outputBatchWriter = new OutputBatchWriter();
  #batchStartTimeMs: number | null = null;
  #lastBatchFlushTimeMs: number | null = null;
  #emitsSinceClockCheck = 0;

  constructor(config: MicropythonEngineConfig = {}) {
    this.#config = {
      maxOutputMemory:
        config.maxOutputMemory ?? DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
      memoryLimit: config.memoryLimit ?? 1024 * 1024 * 50,
      timeout: config.timeout ?? 30_000,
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
      const nextConfig: Required<MicropythonEngineConfig> = { ...this.#config };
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
      }

      if (
        typeof nextConfig.maxOutputMemory !== "number" ||
        !Number.isFinite(nextConfig.maxOutputMemory) ||
        nextConfig.maxOutputMemory <= 0 ||
        nextConfig.maxOutputMemory > MAX_OUTPUT_MEMORY_BYTES
      ) {
        throw new Error("Invalid maxOutputMemory");
      }

      await this.#initializeEngine(nextConfig.memoryLimit);
      this.#config = nextConfig;

      this.#sendResponse({
        id,
        jsonrpc: "2.0",
        result: {
          maxOutputMemory: this.#config.maxOutputMemory,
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
    memoryLimit = this.#config.memoryLimit
  ): Promise<void> {
    this.dispose();
    restoreHostApis();
    captureHostApis();

    this.#mp = await loadMicroPython({
      heapsize: memoryLimit > 0 ? memoryLimit : undefined,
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

    const sensitiveGlobals = [
      "indexedDB",
      "localStorage",
      "Worker",
      "SharedWorker",
      "WebSocket",
      "fetch",
      "XMLHttpRequest",
      "importScripts",
      "document",
    ];
    for (const key of sensitiveGlobals) {
      if (!(key in globalThis)) {
        continue;
      }
      try {
        const deleted = delete (globalThis as Record<string, unknown>)[key];
        if (deleted && !(key in globalThis)) {
          continue;
        }
      } catch {
        // non-configurable — fall through to defineProperty
      }
      try {
        Object.defineProperty(globalThis, key, {
          configurable: true,
          enumerable: false,
          value: undefined,
          writable: false,
        });
      } catch {
        // Already non-configurable from a prior init cycle
      }
    }

    installHttpClient(this.#mp);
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
