/**
 * Browser DOM Worker transport implementation for RPC messaging.
 */

import type {
  RpcTransport,
  RpcTransportMessageHandler,
  RpcTransportUnsubscribe,
} from "./transport.ts";

/**
 * Worker transport adapter wrapping a browser DOM Worker instance.
 *
 * @public
 */
export class WorkerTransport implements RpcTransport {
  readonly #worker: Worker;
  readonly #listeners = new Set<RpcTransportMessageHandler>();

  constructor(worker: Worker) {
    this.#worker = worker;
    this.#worker.onmessage = (event: MessageEvent) => {
      const envelope = { data: event.data };
      for (const listener of this.#listeners) {
        listener(envelope);
      }
    };
  }

  on(handler: RpcTransportMessageHandler): RpcTransportUnsubscribe {
    this.#listeners.add(handler);
    return () => {
      this.#listeners.delete(handler);
    };
  }

  postMessage(message: unknown, transfer?: Transferable[]): void {
    if (transfer && transfer.length > 0) {
      this.#worker.postMessage(message, transfer);
      return;
    }
    this.#worker.postMessage(message);
  }

  terminate(): void {
    this.#worker.terminate();
    this.#listeners.clear();
  }
}
