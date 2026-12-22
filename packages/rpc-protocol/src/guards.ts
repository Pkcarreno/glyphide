/**
 * Runtime type guards for JSON-RPC validation.
 * Pure TypeScript, zero dependencies.
 */

import { EngineMethod } from "./constants.ts";
import { isValidOutputBatchHeader } from "./output-batch.ts";
import type {
  EngineCapabilities,
  EngineOutputBatchPayload,
  EngineOutputPayload,
  HostToEngineRequest,
  JsonRpcFailResponse,
  JsonRpcId,
  JsonRpcMessage,
  JsonRpcNotification,
  JsonRpcOkResponse,
  JsonRpcRequest,
  JsonRpcResponse,
} from "./types.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidJsonRpcId(id: unknown): id is JsonRpcId {
  return (
    typeof id === "string" ||
    (typeof id === "number" && Number.isFinite(id)) ||
    id === null
  );
}

function isJsonRpcErrorObject(
  value: unknown
): value is { code: number; message: string; data?: unknown } {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.code === "number" &&
    Number.isInteger(value.code) &&
    typeof value.message === "string"
  );
}

/**
 * Validates whether a value is a valid JSON-RPC 2.0 message object.
 *
 * @param value - Unknown candidate value to validate.
 * @returns True if value is a non-null object with jsonrpc "2.0".
 *
 * @public
 */
export function isJsonRpcMessage(value: unknown): value is JsonRpcMessage {
  return (
    isRecord(value) &&
    Object.hasOwn(value, "jsonrpc") &&
    value.jsonrpc === "2.0"
  );
}

/**
 * Validates whether a value is a valid JSON-RPC 2.0 request.
 *
 * @param value - Unknown candidate value to validate.
 * @returns True if value has a string method and a primitive identifier.
 *
 * @public
 */
export function isJsonRpcRequest(value: unknown): value is JsonRpcRequest {
  if (!isRecord(value)) {
    return false;
  }
  const { id, method } = value;
  return (
    isJsonRpcMessage(value) &&
    typeof method === "string" &&
    Object.hasOwn(value, "id") &&
    isValidJsonRpcId(id)
  );
}

/**
 * Validates whether a value is a valid JSON-RPC 2.0 notification.
 *
 * @param value - Unknown candidate value to validate.
 * @returns True if value has a string method and no identifier member.
 *
 * @public
 */
export function isJsonRpcNotification(
  value: unknown
): value is JsonRpcNotification {
  if (!isRecord(value)) {
    return false;
  }
  const { method } = value;
  return (
    isJsonRpcMessage(value) &&
    typeof method === "string" &&
    !Object.hasOwn(value, "id") &&
    !("id" in value)
  );
}

/**
 * Validates whether a successful JSON-RPC 2.0 response was provided.
 *
 * @param value - Unknown candidate value to validate.
 * @returns True if result is present and error is strictly absent.
 *
 * @public
 */
export function isJsonRpcOk(value: unknown): value is JsonRpcOkResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id } = value;
  return (
    isJsonRpcMessage(value) &&
    Object.hasOwn(value, "id") &&
    isValidJsonRpcId(id) &&
    Object.hasOwn(value, "result") &&
    !Object.hasOwn(value, "error") &&
    !("error" in value)
  );
}

/**
 * Validates whether a failed JSON-RPC 2.0 error response was provided.
 *
 * @param value - Unknown candidate value to validate.
 * @returns True if error is valid and result is strictly absent.
 *
 * @public
 */
export function isJsonRpcFail(value: unknown): value is JsonRpcFailResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { error, id } = value;
  return (
    isJsonRpcMessage(value) &&
    Object.hasOwn(value, "id") &&
    isValidJsonRpcId(id) &&
    Object.hasOwn(value, "error") &&
    !Object.hasOwn(value, "result") &&
    !("result" in value) &&
    isJsonRpcErrorObject(error)
  );
}

/**
 * Validates whether a value is a valid JSON-RPC 2.0 response.
 *
 * @param value - Unknown candidate value to validate.
 * @returns True if value is a valid success or error response.
 *
 * @public
 */
export function isJsonRpcResponse(value: unknown): value is JsonRpcResponse {
  return isJsonRpcOk(value) || isJsonRpcFail(value);
}

/**
 * Validates whether a value is a recognized host-to-engine JSON-RPC request.
 * Allows adapters to narrow parameters by method without unsafe casts.
 *
 * @param value - Unknown candidate value to validate.
 * @returns True if value is a known host-to-engine request with compatible params.
 *
 * @public
 */
export function isHostToEngineRequest(
  value: unknown
): value is HostToEngineRequest {
  if (!isJsonRpcRequest(value)) {
    return false;
  }

  switch (value.method) {
    case EngineMethod.Init:
      return value.params === undefined || isRecord(value.params);
    case EngineMethod.Run:
      return (
        value.params === undefined ||
        (isRecord(value.params) &&
          (value.params.code === undefined ||
            typeof value.params.code === "string"))
      );
    case EngineMethod.Reset:
    case EngineMethod.Interrupt:
      return true;
    default:
      return false;
  }
}

/**
 * Validates whether a value is a valid ENGINE.OUTPUT notification payload.
 *
 * @param value - Unknown candidate payload from an engine.
 * @returns True if value is a plain object with an own string `type` field.
 *
 * @public
 */
export function isEngineOutputPayload(
  value: unknown
): value is EngineOutputPayload {
  return (
    isRecord(value) &&
    Object.hasOwn(value, "type") &&
    typeof value.type === "string"
  );
}

/**
 * Validates whether a value is a valid payload for ENGINE.OUTPUT_BATCH.
 * Checks own properties, ArrayBuffer bounds, and header bytes in O(1).
 *
 * @param value - Unknown candidate payload from an engine.
 * @returns True if value carries a valid binary batch header matching metadata.
 *
 * @public
 */
export function isEngineOutputBatchPayload(
  value: unknown
): value is EngineOutputBatchPayload {
  if (
    !(
      isRecord(value) &&
      Object.hasOwn(value, "buffer") &&
      Object.hasOwn(value, "byteLength") &&
      Object.hasOwn(value, "count")
    )
  ) {
    return false;
  }

  const { buffer, byteLength, count } = value;
  if (
    !(buffer instanceof ArrayBuffer) ||
    typeof byteLength !== "number" ||
    typeof count !== "number" ||
    !Number.isInteger(byteLength) ||
    !Number.isInteger(count) ||
    byteLength < 0 ||
    count < 0 ||
    byteLength > buffer.byteLength
  ) {
    return false;
  }

  return isValidOutputBatchHeader(buffer, byteLength, count);
}

/**
 * Validates whether a value satisfies the minimum EngineCapabilities contract.
 * Keeps `timeout` optional so the host can apply a default fallback.
 *
 * @param value - Unknown candidate result from an INIT response.
 * @returns True if value declares valid core engine capabilities.
 *
 * @public
 */
export function isEngineCapabilities(
  value: unknown
): value is EngineCapabilities {
  if (!isRecord(value)) {
    return false;
  }
  return (
    Object.hasOwn(value, "id") &&
    typeof value.id === "string" &&
    Object.hasOwn(value, "isInterruptible") &&
    typeof value.isInterruptible === "boolean" &&
    Object.hasOwn(value, "isStateful") &&
    typeof value.isStateful === "boolean" &&
    Object.hasOwn(value, "supportedLanguages") &&
    Array.isArray(value.supportedLanguages) &&
    value.supportedLanguages.every((lang) => typeof lang === "string")
  );
}
