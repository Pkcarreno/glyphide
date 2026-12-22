/**
 * JSON-RPC 2.0 base types.
 * Minimal contract shared by all engines.
 */

import type { EngineMethod } from "./constants.ts";

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest<T = unknown> {
  id: JsonRpcId;
  jsonrpc: "2.0";
  method: string;
  params?: T;
}

export interface JsonRpcNotification<T = unknown> {
  jsonrpc: "2.0";
  method: string;
  params?: T;
}

export interface JsonRpcOkResponse<T = unknown> {
  id: JsonRpcId;
  jsonrpc: "2.0";
  result: T;
}

export interface JsonRpcFailResponse {
  error: {
    code: number;
    message: string;
    data?: unknown;
  };
  id: JsonRpcId;
  jsonrpc: "2.0";
}

export type JsonRpcResponse<T = unknown> =
  JsonRpcOkResponse<T> | JsonRpcFailResponse;

export type JsonRpcMessage =
  JsonRpcRequest | JsonRpcNotification | JsonRpcResponse;

/**
 * Generic output payload sent by engines via ENGINE.OUTPUT notifications.
 * The `type` field is engine-defined, allowing arbitrary output categories
 * (e.g., "log", "warn", "table", "debug"). The consuming application
 * decides how to render each type or falls back to plain text.
 */
export interface EngineOutputPayload {
  data?: unknown;
  type: string;
}

/**
 * Binary batch payload sent by engines via ENGINE.OUTPUT_BATCH notifications.
 *
 * @public
 */
export interface EngineOutputBatchPayload {
  /** Backing buffer that stores the encoded batch bytes. */
  buffer: ArrayBuffer;
  /** Number of valid bytes starting at offset 0 of `buffer`. */
  byteLength: number;
  /** Number of encoded output records contained in the batch. */
  count: number;
}

/**
 * Payload sent by the engine when it needs user input (e.g., Python's input()).
 * Delivered as the `params` of an ENGINE.INPUT_REQUEST JSON-RPC request.
 */
export interface EngineInputRequestParams {
  /** Prompt string shown to the user. */
  prompt: string;
}

/**
 * Result sent by the host in response to an ENGINE.INPUT_REQUEST.
 * Delivered as the `result` of a standard JsonRpcOkResponse.
 */
export interface EngineInputResult {
  /** Value entered by the user. */
  value: string;
}

/**
 * Parameters sent to the engine in an INIT request.
 * The host passes these to configure engine behavior before execution.
 *
 * @public
 */
export interface EngineInitParams {
  /** Language the engine should activate for this session. */
  language?: string;
  /** Maximum byte budget for retained console output. */
  maxOutputMemory?: number;
  /** Maximum memory allowed for the engine runtime in bytes. */
  memoryLimit?: number;
  /** Maximum execution time in milliseconds before timeout. */
  timeout?: number;
}

/**
 * Extensible INIT parameter input accepted by the host.
 * Allows known EngineInitParams fields, engine-specific config interfaces,
 * and extra engine-specific literal keys while rejecting primitives and invalid
 * core field types.
 *
 * @public
 */
export type EngineInitParamsInput =
  (EngineInitParams & Record<string, unknown>) | (EngineInitParams & object);

/**
 * Parameters sent to the engine in a RUN request.
 *
 * @public
 */
export interface EngineRunParams {
  /** Source code to evaluate. */
  code: string;
}

/**
 * Result returned by an engine after a RUN request completes.
 *
 * @public
 */
export type EngineRunResult =
  { executed: true; value?: unknown } | { interrupted: true };

/**
 * Result returned by an engine after an ENGINE.RESET request completes.
 *
 * @public
 */
export interface EngineResetResult {
  reset: true;
}

/**
 * Capabilities reported by an engine in its INIT response.
 * Engines self-report what they support; the host uses this
 * to adapt the UI and available operations.
 */
export interface EngineCapabilities {
  /** Engine's self-reported canonical identifier. */
  id: string;
  /** Whether the engine supports mid-execution interruption. */
  isInterruptible: boolean;
  /** Whether the engine retains state between RUN calls. */
  isStateful: boolean;
  /** Types of ENGINE.OUTPUT messages this engine can emit (e.g., 'log', 'error'). */
  outputTypes?: readonly string[];
  /** Languages this engine can execute. */
  supportedLanguages: readonly string[];
  /** Whether the engine may emit ENGINE.INPUT_REQUEST during execution. */
  supportsInput?: boolean;
}

/**
 * Full result returned by the engine after a successful INIT handshake.
 * Combines confirmed runtime config with engine capabilities.
 */
export interface EngineInitResult extends EngineCapabilities {
  /** Confirmed maximum byte budget for retained console output. */
  maxOutputMemory?: number;
  /** Confirmed execution timeout in milliseconds. */
  timeout: number;
}

/**
 * Request contract map from host to engine.
 * Maps each method to its outgoing parameter shape and expected result shape.
 *
 * @public
 */
export interface HostToEngineRequests {
  [EngineMethod.Init]: {
    params?: EngineInitParamsInput;
    result: EngineInitResult;
  };
  [EngineMethod.Interrupt]: {
    params?: undefined;
    result: unknown;
  };
  [EngineMethod.Reset]: {
    params?: undefined;
    result: EngineResetResult;
  };
  [EngineMethod.Run]: {
    params: EngineRunParams;
    result: EngineRunResult;
  };
}

/**
 * Notification contract map from host to engine.
 *
 * @public
 */
export interface HostToEngineNotifications {
  [EngineMethod.Interrupt]: undefined;
}

/**
 * Request contract map from engine to host.
 *
 * @public
 */
export interface EngineToHostRequests {
  [EngineMethod.InputRequest]: {
    params: EngineInputRequestParams;
    result: EngineInputResult;
  };
}

/**
 * Notification contract map from engine to host.
 *
 * @public
 */
export interface EngineToHostNotifications {
  [EngineMethod.Output]: EngineOutputPayload;
  [EngineMethod.OutputBatch]: EngineOutputBatchPayload;
}

/**
 * Discriminated union of incoming host-to-engine JSON-RPC requests.
 * Allows engine adapters to narrow request parameters inside a method switch
 * without manual type assertions.
 *
 * @public
 */
export type HostToEngineRequest =
  | (JsonRpcRequest<EngineInitParams> & {
      method: typeof EngineMethod.Init;
    })
  | (JsonRpcRequest<Partial<EngineRunParams>> & {
      method: typeof EngineMethod.Run;
    })
  | (JsonRpcRequest<undefined> & {
      method: typeof EngineMethod.Reset;
    })
  | (JsonRpcRequest<undefined> & {
      method: typeof EngineMethod.Interrupt;
    });
