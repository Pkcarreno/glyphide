/**
 * Wraps transport messaging with single-pass JSON-RPC 2.0 validation
 * and classified handler dispatch.
 */

import { RpcErrorCode } from "@glyphide/rpc-protocol/constants";
import {
  isJsonRpcFail,
  isJsonRpcNotification,
  isJsonRpcOk,
  isJsonRpcRequest,
} from "@glyphide/rpc-protocol/guards";
import type {
  HostToEngineNotifications,
  HostToEngineRequests,
  JsonRpcFailResponse,
  JsonRpcId,
  JsonRpcNotification,
  JsonRpcOkResponse,
  JsonRpcRequest,
} from "@glyphide/rpc-protocol/types";
import type { RpcTransport, RpcTransportUnsubscribe } from "./transport.ts";
import { toRpcTransport } from "./transport.ts";

/**
 * Classified callbacks invoked by MessageBus after a single guard pass.
 *
 * @public
 */
export interface MessageBusHandlers {
  onFail?: (response: JsonRpcFailResponse) => void;
  onNotification?: (notification: JsonRpcNotification) => void;
  onOk?: (response: JsonRpcOkResponse) => void;
  onRequest?: (request: JsonRpcRequest) => void;
}

/**
 * Typed outgoing host-to-engine request descriptor.
 *
 * @public
 */
export type OutgoingRequest<M extends keyof HostToEngineRequests> =
  undefined extends HostToEngineRequests[M]["params"]
    ? { method: M; params?: HostToEngineRequests[M]["params"] }
    : { method: M; params: HostToEngineRequests[M]["params"] };

/**
 * Typed outgoing host-to-engine notification descriptor.
 *
 * @public
 */
export type OutgoingNotification<M extends keyof HostToEngineNotifications> =
  HostToEngineNotifications[M] extends undefined
    ? { method: M; params?: undefined }
    : { method: M; params: HostToEngineNotifications[M] };

/**
 * Manages bidirectional JSON-RPC message flow across an RpcTransport seam.
 *
 * @public
 */
export class MessageBus {
  readonly #transport: RpcTransport;
  readonly #handlers: MessageBusHandlers;
  #unsubscribe: RpcTransportUnsubscribe | null;

  constructor(
    transportOrWorker: RpcTransport | Worker,
    handlers: MessageBusHandlers
  ) {
    this.#transport = toRpcTransport(transportOrWorker);
    this.#handlers = handlers;
    this.#unsubscribe = this.#transport.on(this.#handleMessage.bind(this));
  }

  /**
   * Sends a typed JSON-RPC request expecting a response with a matching ID.
   */
  sendRequest<M extends keyof HostToEngineRequests>(
    message: OutgoingRequest<M>,
    id: number
  ): void {
    const request: JsonRpcRequest = {
      id,
      jsonrpc: "2.0",
      method: message.method,
      params: message.params,
    };
    this.#transport.postMessage(request);
  }

  /**
   * Sends a typed fire-and-forget JSON-RPC notification without an ID.
   */
  sendNotification<M extends keyof HostToEngineNotifications>(
    message: OutgoingNotification<M>
  ): void {
    const notification: JsonRpcNotification = {
      jsonrpc: "2.0",
      method: message.method,
      params: message.params,
    };
    this.#transport.postMessage(notification);
  }

  /**
   * Sends a JSON-RPC success response back to the transport peer.
   * Used by the host to reply to engine requests (e.g. ENGINE.INPUT_REQUEST).
   */
  sendResponse(id: JsonRpcId, result: unknown): void {
    const response: JsonRpcOkResponse = {
      id,
      jsonrpc: "2.0",
      result,
    };
    this.#transport.postMessage(response);
  }

  /**
   * Unsubscribes the MessageBus listener from the underlying Transport.
   */
  terminate(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = null;
  }

  /**
   * Validates an incoming message once and invokes the matching handler.
   */
  #handleMessage(event: { data: unknown }): void {
    const { data } = event;
    if (typeof data !== "object" || data === null) {
      return;
    }

    // Check notification shape first because output notifications dominate traffic.
    if (!("id" in data)) {
      if (isJsonRpcNotification(data)) {
        this.#handlers.onNotification?.(data);
      }
      return;
    }

    if (isJsonRpcOk(data)) {
      this.#handlers.onOk?.(data);
      return;
    }

    if (isJsonRpcFail(data)) {
      this.#handlers.onFail?.(data);
      return;
    }

    if (isJsonRpcRequest(data)) {
      this.#handlers.onRequest?.(data);
      return;
    }

    // Malformed response envelope targeting a pending request:
    // contains an identifier and no method, but failed response validation.
    if (
      !("method" in data) &&
      (typeof (data as { id: unknown }).id === "string" ||
        typeof (data as { id: unknown }).id === "number" ||
        (data as { id: unknown }).id === null)
    ) {
      this.#handlers.onFail?.({
        error: {
          code: RpcErrorCode.InvalidRequest,
          message: "Protocol error: malformed response envelope",
        },
        id: (data as { id: JsonRpcId }).id,
        jsonrpc: "2.0",
      });
    }
  }
}
