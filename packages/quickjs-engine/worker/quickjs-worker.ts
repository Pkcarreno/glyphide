import "../src/symbol-dispose-polyfill.ts";
import {
  preloadQuickJSModule,
  QuickJSEngineAdapter,
} from "../src/quickjs-adapter.ts";

interface WorkerGlobalScopeLike {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
}

// Engine tsconfig includes DOM lib, where Window.postMessage rejects a transfer list.
const workerSelf = self as unknown as WorkerGlobalScopeLike;

preloadQuickJSModule();

const adapter = new QuickJSEngineAdapter();

adapter.setup(
  (response) => {
    workerSelf.postMessage(response);
  },
  (method, params, transfer) => {
    const envelope = {
      jsonrpc: "2.0",
      method,
      params,
    };
    if (transfer && transfer.length > 0) {
      workerSelf.postMessage(envelope, transfer);
      return;
    }
    workerSelf.postMessage(envelope);
  }
);

workerSelf.onmessage = (event: MessageEvent) => {
  adapter.handleMessage(event.data);
};
