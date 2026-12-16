import { EngineMethod, RpcErrorCode } from "@glyphide/rpc-protocol/constants";
import { isHostToEngineRequest } from "@glyphide/rpc-protocol/guards";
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
import { OutputRateLimiter } from "./output-rate-limiter.ts";
import type {
  ConsoleToken,
  QuickJSEngineConfig,
  QuickJSOutputPayload,
} from "./types.ts";
import { defaultCapabilities } from "./types.ts";

type NotificationHandler = (method: string, params?: object) => void;
type ResponseSender = (
  response: JsonRpcOkResponse | JsonRpcFailResponse
) => void;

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
  readonly #rateLimiter: OutputRateLimiter;

  constructor(config: QuickJSEngineConfig = {}) {
    this.#config = {
      maxOutputRate: config.maxOutputRate ?? 5000,
      memoryLimit: config.memoryLimit ?? 1024 * 1024 * 100, // 100MB default
      timeout: config.timeout ?? 30_000,
    };
    this.#sendResponse = () => {
      throw new Error("Response sender not configured");
    };
    this.#onNotification = () => {
      /* noop */
    };
    this.#rateLimiter = new OutputRateLimiter({
      maxMessagesPerWindow: this.#config.maxOutputRate,
      onSuppressedFlush: (suppressedCount) => {
        this.#onNotification(EngineMethod.Output, {
          data: `${suppressedCount} messages omitted due to high frequency.`,
          type: "system",
        } satisfies QuickJSOutputPayload);
      },
    });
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
    this.#rateLimiter.resetLimits();
    this.#context?.dispose();
    this.#context = null;
    this.#runtime?.dispose();
    this.#runtime = null;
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
      if (params) {
        this.#config = {
          ...this.#config,
          ...(params as Partial<QuickJSEngineConfig>),
        };
      }

      if (this.#config.timeout <= 0 || !Number.isFinite(this.#config.timeout)) {
        throw new Error("Invalid timeout");
      }

      if (
        this.#config.maxOutputRate <= 0 ||
        !Number.isFinite(this.#config.maxOutputRate)
      ) {
        throw new Error("Invalid maxOutputRate");
      }

      if (
        this.#config.memoryLimit < 0 ||
        this.#config.memoryLimit > 1024 * 1024 * 1024
      ) {
        // Max 1GB
        throw new Error("Invalid memory limit");
      }

      const qjs = await loadQuickJSModule();
      this.dispose();

      this.#runtime = qjs.newRuntime();
      if (this.#config.memoryLimit > 0) {
        this.#runtime.setMemoryLimit(this.#config.memoryLimit);
      }

      this.#rateLimiter.updateMaxMessagesPerWindow(this.#config.maxOutputRate);
      this.#context = this.#runtime.newContext();
      this.#injectSecurityPrelude();
      this.#injectConsole();
      this.#injectFetch();

      this.#sendResponse({
        id,
        jsonrpc: "2.0",
        result: {
          maxOutputRate: this.#config.maxOutputRate,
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

    const executionTimeoutMs = this.#config.timeout;
    const executionStartTime = Date.now();
    this.#runtime.setInterruptHandler(
      () => Date.now() - executionStartTime >= executionTimeoutMs
    );

    const code = params?.code ?? "";

    try {
      const result = this.#context.evalCode(code);

      if (result.error) {
        const errorVal: unknown = this.#context.dump(result.error);
        result.error.dispose();

        const errorMsg =
          typeof errorVal === "object" && errorVal !== null
            ? `${(errorVal as Record<string, unknown>).name || "Error"}: ${(errorVal as Record<string, unknown>).message || JSON.stringify(errorVal)}`
            : String(errorVal);

        this.#sendResponse({
          error: { code: RpcErrorCode.InternalError, message: errorMsg },
          id,
          jsonrpc: "2.0",
        });
        return;
      }

      const valueMsg = this.#safeDump(result.value);
      result.value.dispose();

      // QuickJS handles async jobs separately. We execute any pending promises.
      this.#runtime.executePendingJobs();

      this.#sendResponse({
        id,
        jsonrpc: "2.0",
        result: { executed: true, value: valueMsg },
      });
    } catch (error) {
      this.#sendResponse({
        error: {
          code: RpcErrorCode.InternalError,
          message: `Execution failed: ${error instanceof Error ? error.message : String(error)}`,
        },
        id,
        jsonrpc: "2.0",
      });
    } finally {
      this.#runtime.removeInterruptHandler();
      this.#rateLimiter.flushSuppressedNotice();
    }
  }

  /**
   * Resets the execution context within the existing runtime.
   * Disposes the current QuickJSContext and creates a fresh one
   * with console and fetch re-injected. The WASM module and
   * runtime memory pool persist across resets.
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
      this.#rateLimiter.resetLimits();
      this.#context?.dispose();
      this.#context = this.#runtime.newContext();
      this.#injectSecurityPrelude();
      this.#injectConsole();
      this.#injectFetch();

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

    // Bind host callback that receives (method, jsonTokens)
    const emitHandle = ctx.newFunction(
      "__glyphide_emit__",
      (methodHandle, jsonHandle) => {
        if (!this.#rateLimiter.shouldAllowMessage()) {
          return;
        }

        const method = ctx.getString(methodHandle);
        const json = ctx.getString(jsonHandle);

        let tokens: ConsoleToken[];
        try {
          tokens = JSON.parse(json) as ConsoleToken[];
        } catch {
          tokens = [{ type: "string", value: json }];
        }

        this.#onNotification(EngineMethod.Output, {
          data: tokens,
          type: method as Exclude<QuickJSOutputPayload["type"], "system">,
        } satisfies QuickJSOutputPayload);
      }
    );

    ctx.setProp(ctx.global, "__glyphide_emit__", emitHandle);
    emitHandle.dispose();

    // Evaluate the AST builder which sets up globalThis.console
    const result = ctx.evalCode(consoleAstSource);
    if (result.error) {
      result.error.dispose();
    } else {
      result.value.dispose();
    }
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
            return innerPromise.handle;
          });

          const textFn = ctx.newFunction("text", () => {
            const innerPromise = ctx.newPromise();
            const textHandle = ctx.newString(text);
            innerPromise.resolve(textHandle);
            textHandle.dispose();
            this.#runtime?.executePendingJobs();
            return innerPromise.handle;
          });

          this.#context.setProp(responseHandle, "json", jsonFn);
          this.#context.setProp(responseHandle, "text", textFn);

          promise.resolve(responseHandle);
          responseHandle.dispose();
          jsonFn.dispose();
          textFn.dispose();
          this.#runtime.executePendingJobs();
        })
        .catch((err) => {
          if (!(this.#context && this.#runtime)) {
            return;
          }
          const errHandle = this.#context.newString(err.message);
          promise.reject(errHandle);
          errHandle.dispose();
          this.#runtime.executePendingJobs();
        });

      return promise.handle;
    });

    ctx.setProp(ctx.global, "fetch", fetchHandle);
    fetchHandle.dispose();
  }
}
