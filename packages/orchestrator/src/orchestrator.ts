/**
 * Main controller for engine execution.
 * Manages transport lifecycle, promise registry, and RPC messaging.
 */

import { EngineMethod } from "@glyphide/rpc-protocol/constants";
import {
  isEngineCapabilities,
  isEngineOutputBatchPayload,
  isEngineOutputPayload,
} from "@glyphide/rpc-protocol/guards";
import { decodeOutputBatch } from "@glyphide/rpc-protocol/output-batch";
import type {
  EngineInitParamsInput,
  EngineInitResult,
  EngineOutputBatchPayload,
  EngineOutputPayload,
  HostToEngineRequests,
  JsonRpcNotification,
  JsonRpcOkResponse,
  JsonRpcRequest,
} from "@glyphide/rpc-protocol/types";
import type { OutgoingRequest } from "./message-bus.ts";
import { MessageBus } from "./message-bus.ts";
import { PromiseRegistry } from "./promise-registry.ts";
import type { EngineTransportFactory, RpcTransport } from "./transport.ts";
import { toRpcTransport } from "./transport.ts";

const DEFAULT_TIMEOUT_MS = 30_000;
let perfMarkSequence = 0;

const noopPerfSpan = (): void => {
  // No-op when User Timing API is unavailable.
};

function startPerfSpan(name: string): () => void {
  const perf = globalThis.performance;
  if (
    typeof perf === "undefined" ||
    typeof perf.mark !== "function" ||
    typeof perf.measure !== "function"
  ) {
    return noopPerfSpan;
  }

  perfMarkSequence += 1;
  const startMark = `${name}:start:${perfMarkSequence}`;
  let isEnded = false;

  try {
    perf.mark(startMark);
  } catch {
    return noopPerfSpan;
  }

  return () => {
    if (isEnded) {
      return;
    }
    isEnded = true;
    try {
      perf.measure(name, startMark);
      if (typeof perf.clearMarks === "function") {
        perf.clearMarks(startMark);
      }
    } catch {
      // Ignore errors if timing buffers were cleared during recovery.
    }
  };
}

/**
 * Extracts a human-readable message from an unknown catch value.
 * Handles Error instances, plain JSON-RPC error objects ({ code, message }),
 * and any other value via String coercion.
 */
function extractMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  const asRecord = error as Record<string, unknown>;
  if (typeof asRecord.message === "string") {
    return asRecord.message;
  }
  return String(error);
}

/**
 * Returns the abort reason from an aborted signal, falling back to a standard
 * AbortError DOMException if a custom signal stub leaves reason undefined.
 */
function getAbortReason(signal: AbortSignal): unknown {
  return (
    signal.reason ??
    new DOMException("The operation was aborted.", "AbortError")
  );
}

/**
 * Races an existing promise against an optional AbortSignal without canceling
 * the underlying work (used for awaiting background worker recovery).
 */
function raceWithSignal<T>(
  promise: Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    return Promise.reject(getAbortReason(signal));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(getAbortReason(signal));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      }
    );
  });
}

/**
 * Per-call options for orchestrator RPC operations.
 *
 * @public
 */
export interface OrchestratorRequestOptions {
  /** Optional signal to cooperatively abort an in-flight request. */
  signal?: AbortSignal;
}

/**
 * Phantom-typed worker factory.
 * The generic parameter carries the engine's output payload shape
 * through the type system without adding runtime overhead.
 *
 * @public
 */
export type EngineWorkerFactory<
  TPayload extends EngineOutputPayload = EngineOutputPayload,
> = (() => Worker | RpcTransport) & {
  readonly _payloadType?: TPayload;
};

/**
 * Extracts the payload type carried by an `EngineWorkerFactory` or `EngineTransportFactory`.
 *
 * @public
 */
export type InferEnginePayload<TFactory> = TFactory extends {
  readonly _payloadType?: infer P;
}
  ? P extends EngineOutputPayload
    ? P
    : EngineOutputPayload
  : EngineOutputPayload;

/**
 * Event subscriptions for engine orchestration.
 *
 * @public
 */
export interface OrchestratorEvents<
  TPayload extends EngineOutputPayload = EngineOutputPayload,
> {
  onEngineReady?: (result: EngineInitResult) => void;
  /**
   * Called when the engine requests user input during execution.
   * The `reply` function must be called with the user's value to unblock
   * the engine. If this handler is not registered, the orchestrator
   * auto-replies with an empty string.
   */
  onInputRequest?: (prompt: string, reply: (value: string) => void) => void;
  onOutput?: (payload: TPayload) => void;
  /**
   * Receives raw ENGINE.OUTPUT_BATCH frames without decoding.
   * When omitted, the orchestrator decodes batch records into `onOutput`.
   */
  onOutputBatch?: (batch: EngineOutputBatchPayload) => void;
}

/**
 * Configuration options for EngineOrchestrator.
 *
 * @public
 */
export interface OrchestratorConfig<
  TFactory extends
    | EngineWorkerFactory
    | EngineTransportFactory = EngineWorkerFactory,
> {
  /** Factory function to create the engine transport instance. */
  createTransport?: TFactory;
  /** Factory function to create the engine worker instance. Kept for backwards compatibility. */
  createWorker?: TFactory;
  /** Event handlers. */
  events?: OrchestratorEvents<InferEnginePayload<TFactory>>;
  /** Enable worker mode. If false, runs inline (future). */
  useWorker?: boolean;
}

/**
 * Orchestrates engine execution and lifecycles via the RpcTransport seam.
 *
 * @public
 */
export class EngineOrchestrator<
  TFactory extends
    | EngineWorkerFactory
    | EngineTransportFactory = EngineWorkerFactory,
> {
  readonly #config: OrchestratorConfig<TFactory>;
  readonly #registry: PromiseRegistry;
  #transport: RpcTransport | null = null;
  #bus: MessageBus | null = null;
  #nextId = 0;
  #timeout = DEFAULT_TIMEOUT_MS;
  #lastInitParams?: EngineInitParamsInput;
  #recoveryPromise: Promise<void> | null = null;

  constructor(config: OrchestratorConfig<TFactory>) {
    this.#config = {
      createTransport: config.createTransport,
      createWorker: config.createWorker,
      events: config.events ?? {},
      useWorker: config.useWorker ?? true,
    } as OrchestratorConfig<TFactory>;
    this.#registry = new PromiseRegistry();
  }

  /**
   * Initializes the engine transport and performs handshake.
   *
   * @param configParams - Optional configuration to pass to the engine during initialization.
   * @param options - Optional request options including a cooperative AbortSignal.
   */
  async init(
    configParams?: EngineInitParamsInput,
    options?: OrchestratorRequestOptions
  ): Promise<EngineInitResult> {
    if (options?.signal?.aborted) {
      throw getAbortReason(options.signal);
    }

    this.#lastInitParams = configParams;

    if (this.#config.useWorker) {
      this.#spawnTransport();
    }

    let response: JsonRpcOkResponse<EngineInitResult>;
    try {
      response = await this.#sendRequest(
        {
          method: EngineMethod.Init,
          params: configParams,
        },
        options
      );
    } catch (error) {
      if (options?.signal?.aborted) {
        throw error;
      }
      throw new Error(`Init failed: ${extractMessage(error)}`, {
        cause: error,
      });
    }

    const rawResult: unknown = response.result;
    if (!isEngineCapabilities(rawResult)) {
      throw new Error(
        "Init failed: Protocol error: invalid engine capabilities"
      );
    }

    const rawTimeout = (rawResult as { timeout?: unknown }).timeout;
    const timeout =
      typeof rawTimeout === "number" &&
      Number.isFinite(rawTimeout) &&
      rawTimeout > 0
        ? rawTimeout
        : DEFAULT_TIMEOUT_MS;

    const result: EngineInitResult = {
      ...rawResult,
      timeout,
    };

    this.#timeout = timeout;
    this.#config.events?.onEngineReady?.(result);

    return result;
  }

  /**
   * Executes code in the engine.
   *
   * @param code - Source code string to evaluate.
   * @param options - Optional request options including a cooperative AbortSignal.
   */
  async run(code: string, options?: OrchestratorRequestOptions): Promise<void> {
    if (options?.signal?.aborted) {
      throw getAbortReason(options.signal);
    }

    if (this.#recoveryPromise) {
      await raceWithSignal(this.#recoveryPromise, options?.signal);
    }

    try {
      await this.#sendRequest(
        {
          method: EngineMethod.Run,
          params: { code },
        },
        options
      );
    } catch (error) {
      if (options?.signal?.aborted) {
        throw error;
      }
      throw new Error(`Execution failed: ${extractMessage(error)}`, {
        cause: error,
      });
    }
  }

  /**
   * Forcefully interrupts the running execution by terminating the transport.
   * State is lost, but the Orchestrator is automatically restored to a usable state.
   */
  async interrupt(): Promise<void> {
    if (!this.#transport) {
      return;
    }

    const endInterrupt = startPerfSpan("glyphide:engine:interrupt-recover");
    try {
      // Terminate transport to force stop synchronous WASM execution
      this.#transport.terminate?.();
      this.#bus?.terminate();
      this.#transport = null;
      this.#bus = null;

      // Clear pending promises (which rejects them with "Worker terminated")
      this.#registry.clear();

      // Notify listeners that execution was forcefully interrupted
      this.#config.events?.onOutput?.({
        data: "Execution interrupted",
        type: "system",
      } as InferEnginePayload<TFactory>);

      this.#recoveryPromise = (async () => {
        // Respawn transport and reinitialize
        if (this.#config.useWorker) {
          this.#spawnTransport();
        }

        try {
          await this.#sendRequest({
            method: EngineMethod.Init,
            params: this.#lastInitParams,
          });
        } catch {
          // Silently ignore init errors on respawn to keep orchestrator alive
        }
      })();

      await this.#recoveryPromise;
      this.#recoveryPromise = null;
    } finally {
      endInterrupt();
    }
  }

  /**
   * Resets the engine execution context without destroying
   * the worker or reloading the WASM module.
   * All previously declared variables and state are cleared.
   *
   * @param options - Optional request options including a cooperative AbortSignal.
   * @throws If the orchestrator is not initialized, aborted, or the reset fails.
   */
  async reset(options?: OrchestratorRequestOptions): Promise<void> {
    if (options?.signal?.aborted) {
      throw getAbortReason(options.signal);
    }

    try {
      await this.#sendRequest(
        {
          method: EngineMethod.Reset,
        },
        options
      );
    } catch (error) {
      if (options?.signal?.aborted) {
        throw error;
      }
      throw new Error(`Reset failed: ${extractMessage(error)}`, {
        cause: error,
      });
    }
  }

  /**
   * Terminates the transport and cleans up promises.
   */
  terminate(): void {
    if (this.#transport) {
      this.#transport.terminate?.();
      this.#bus?.terminate();
      this.#registry.clear();
      this.#transport = null;
      this.#bus = null;
    }
  }

  #spawnTransport(): void {
    const factory = this.#config.createTransport ?? this.#config.createWorker;
    if (!factory) {
      throw new Error("createTransport or createWorker factory not provided");
    }
    const raw = factory();
    this.#transport = toRpcTransport(raw);
    this.#bus = new MessageBus(this.#transport, {
      onFail: (response) => {
        this.#registry.reject(response.id, response.error);
      },
      onNotification: (notification) => {
        this.#handleNotification(notification);
      },
      onOk: (response) => {
        this.#registry.resolve(response.id, response.result);
      },
      onRequest: (request) => {
        this.#handleEngineRequest(request);
      },
    });
  }

  /**
   * Handles incoming JSON-RPC requests from the engine.
   * Currently supports ENGINE.INPUT_REQUEST for stdin prompts.
   */
  #handleEngineRequest(request: JsonRpcRequest): void {
    if (request.method === EngineMethod.InputRequest) {
      const params =
        typeof request.params === "object" && request.params !== null
          ? (request.params as Record<string, unknown>)
          : undefined;
      const prompt = typeof params?.prompt === "string" ? params.prompt : "";

      const reply = (value: string): void => {
        this.#bus?.sendResponse(request.id, { value });
      };

      if (this.#config.events?.onInputRequest) {
        this.#config.events.onInputRequest(prompt, reply);
      } else {
        reply("");
      }
    }
  }

  #handleNotification(notification: JsonRpcNotification): void {
    if (notification.method === EngineMethod.OutputBatch) {
      this.#handleOutputBatchNotification(notification.params);
      return;
    }

    if (
      notification.method === EngineMethod.Output &&
      isEngineOutputPayload(notification.params)
    ) {
      this.#config.events?.onOutput?.(
        notification.params as InferEnginePayload<TFactory>
      );
    }
  }

  #handleOutputBatchNotification(params: unknown): void {
    if (!isEngineOutputBatchPayload(params)) {
      return;
    }

    const onOutputBatch = this.#config.events?.onOutputBatch;
    if (onOutputBatch) {
      onOutputBatch(params);
      return;
    }

    const onOutput = this.#config.events?.onOutput;
    if (!onOutput) {
      return;
    }

    let records: ReturnType<typeof decodeOutputBatch>;
    try {
      records = decodeOutputBatch(params);
    } catch {
      return;
    }

    for (const record of records) {
      onOutput({
        data: record.data,
        type: record.type,
      } as InferEnginePayload<TFactory>);
    }
  }

  async #sendRequest<M extends keyof HostToEngineRequests>(
    message: OutgoingRequest<M>,
    options?: OrchestratorRequestOptions
  ): Promise<JsonRpcOkResponse<HostToEngineRequests[M]["result"]>> {
    const signal = options?.signal;
    if (signal?.aborted) {
      throw getAbortReason(signal);
    }

    if (!this.#bus && this.#config.useWorker) {
      throw new Error("Orchestrator not initialized");
    }

    const id = this.#nextId;
    this.#nextId += 1;
    const [promise, _resolve, reject] =
      this.#registry.register<HostToEngineRequests[M]["result"]>(id);

    const isRun = message.method === EngineMethod.Run;
    const timeoutMs = isRun ? this.#timeout + 100 : DEFAULT_TIMEOUT_MS;
    const requestStartTime = Date.now();

    const requestTimeoutId = setTimeout(() => {
      if (this.#registry.size > 0) {
        reject(new Error("Request timeout"));
        // We trigger an interrupt (transport.terminate()) slightly after the
        // timeout to reclaim resources if an engine lacks graceful interruption
        // support (like Micropython) and is stuck in a synchronous infinite loop.
        this.interrupt().catch(() => {
          /* noop */
        });
      }
    }, timeoutMs);

    const onAbort = (): void => {
      clearTimeout(requestTimeoutId);
      reject(getAbortReason(signal as AbortSignal));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
    this.#bus?.sendRequest(message, id);

    try {
      const result = await promise;
      if (Date.now() - requestStartTime >= timeoutMs) {
        await this.interrupt().catch(() => {
          /* noop */
        });
        throw new Error("Request timeout");
      }
      return {
        id,
        jsonrpc: "2.0",
        result,
      };
    } finally {
      clearTimeout(requestTimeoutId);
      signal?.removeEventListener("abort", onAbort);
    }
  }
}
