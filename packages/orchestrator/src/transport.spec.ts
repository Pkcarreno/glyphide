import type {
  JsonRpcFailResponse,
  JsonRpcOkResponse,
} from "@glyphide/rpc-protocol/types";
import { describe, expect, it, vi } from "vitest";
import { MessageBus } from "./message-bus.ts";
import { PromiseRegistry } from "./promise-registry.ts";
import type {
  DirectTransportAdapter,
  RpcTransport,
  RpcTransportMessageEvent,
} from "./transport.ts";
import {
  createDirectTransport,
  createWorkerTransport,
  toRpcTransport,
} from "./transport.ts";

describe("WorkerTransport", () => {
  it("forwards postMessage to the underlying worker", () => {
    const mockWorker = {
      onmessage: null as ((ev: MessageEvent) => void) | null,
      postMessage: vi.fn(),
      terminate: vi.fn(),
    } as unknown as Worker;

    const transport = createWorkerTransport(mockWorker);
    transport.postMessage({ hello: "world" });

    expect(mockWorker.postMessage).toHaveBeenCalledWith({ hello: "world" });

    transport.postMessage({ empty: true }, []);
    expect(mockWorker.postMessage).toHaveBeenLastCalledWith({ empty: true });
  });

  it("forwards non-empty transfer lists to worker.postMessage", () => {
    const mockWorker = {
      onmessage: null as ((ev: MessageEvent) => void) | null,
      postMessage: vi.fn(),
      terminate: vi.fn(),
    } as unknown as Worker;

    const transport = createWorkerTransport(mockWorker);
    const buffer = new ArrayBuffer(16);
    const message = { buffer };
    const transfer: Transferable[] = [buffer];

    transport.postMessage(message, transfer);

    expect(mockWorker.postMessage).toHaveBeenCalledWith(message, transfer);
  });

  it("routes incoming worker messages to subscribed listeners and supports cleanup", () => {
    let capturedOnMessage: ((ev: MessageEvent) => void) | null = null;
    const mockWorker = {
      set onmessage(handler: ((ev: MessageEvent) => void) | null) {
        capturedOnMessage = handler;
      },
      postMessage: vi.fn(),
      terminate: vi.fn(),
    } as unknown as Worker;

    const transport = createWorkerTransport(mockWorker);
    const firstHandler = vi.fn();
    const secondHandler = vi.fn();
    const unsubscribeFirst = transport.on(firstHandler);
    transport.on(secondHandler);

    (capturedOnMessage as ((ev: MessageEvent) => void) | null)?.({
      data: { result: "ok" },
    } as MessageEvent);

    expect(firstHandler).toHaveBeenCalledWith({ data: { result: "ok" } });
    expect(secondHandler).toHaveBeenCalledWith({ data: { result: "ok" } });

    unsubscribeFirst();

    (capturedOnMessage as ((ev: MessageEvent) => void) | null)?.({
      data: { result: "second" },
    } as MessageEvent);

    expect(firstHandler).toHaveBeenCalledTimes(1);
    expect(secondHandler).toHaveBeenCalledTimes(2);
  });

  it("terminates worker and clears listeners when terminate is called", () => {
    let capturedOnMessage: ((ev: MessageEvent) => void) | null = null;
    const mockWorker = {
      set onmessage(handler: ((ev: MessageEvent) => void) | null) {
        capturedOnMessage = handler;
      },
      postMessage: vi.fn(),
      terminate: vi.fn(),
    } as unknown as Worker;

    const transport = createWorkerTransport(mockWorker);
    const listener = vi.fn();
    transport.on(listener);
    transport.terminate();

    expect(mockWorker.terminate).toHaveBeenCalled();

    (capturedOnMessage as ((ev: MessageEvent) => void) | null)?.({
      data: { result: "late" },
    } as MessageEvent);
    expect(listener).not.toHaveBeenCalled();
  });
});

const waitForNextTransportMessage = (
  transport: RpcTransport
): Promise<RpcTransportMessageEvent> =>
  new Promise((resolve) => {
    const unsubscribe = transport.on((event) => {
      unsubscribe();
      resolve(event);
    });
  });

const flushDirectTransportQueue = (): Promise<void> =>
  new Promise((resolve) => {
    // Match DirectTransport's outbound scheduling phase so assertions run after queued emissions.
    const scheduleImmediate = (
      globalThis as { setImmediate?: (callback: () => void) => void }
    ).setImmediate;
    if (typeof scheduleImmediate === "function") {
      scheduleImmediate(resolve);
      return;
    }
    setTimeout(resolve, 0);
  });

describe("DirectTransport", () => {
  it("forwards postMessage to adapter.handleMessage", async () => {
    const adapter: DirectTransportAdapter = {
      handleMessage: vi.fn(),
      setup: vi.fn(),
    };

    const transport = createDirectTransport(adapter);
    transport.postMessage({ id: 1, jsonrpc: "2.0", method: "init" });
    await Promise.resolve();

    expect(adapter.handleMessage).toHaveBeenCalledWith({
      id: 1,
      jsonrpc: "2.0",
      method: "init",
    });
  });

  it("routes adapter responses to subscribed listeners and supports cleanup", async () => {
    let capturedSendResponse!: (response: JsonRpcOkResponse) => void;
    const adapter: DirectTransportAdapter = {
      handleMessage: vi.fn(),
      setup(sendResponse) {
        capturedSendResponse = sendResponse;
      },
    };

    const transport = createDirectTransport(adapter);
    const listener = vi.fn();
    const unsubscribe = transport.on(listener);
    const firstDelivery = waitForNextTransportMessage(transport);

    capturedSendResponse({ id: 1, jsonrpc: "2.0", result: { ready: true } });
    await firstDelivery;

    expect(listener).toHaveBeenCalledWith({
      data: { id: 1, jsonrpc: "2.0", result: { ready: true } },
    });

    unsubscribe();
    const secondDelivery = waitForNextTransportMessage(transport);
    capturedSendResponse({ id: 2, jsonrpc: "2.0", result: { ready: true } });
    await secondDelivery;

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("routes adapter notifications to subscribed listeners", async () => {
    let capturedOnNotification!: (method: string, params?: unknown) => void;
    const adapter: DirectTransportAdapter = {
      handleMessage: vi.fn(),
      setup(_sendResponse, onNotification) {
        capturedOnNotification = onNotification;
      },
    };

    const transport = createDirectTransport(adapter);
    const listener = vi.fn();
    transport.on(listener);
    const delivery = waitForNextTransportMessage(transport);

    capturedOnNotification("engine.output", { data: "test", type: "log" });
    await delivery;

    expect(listener).toHaveBeenCalledWith({
      data: {
        jsonrpc: "2.0",
        method: "engine.output",
        params: { data: "test", type: "log" },
      },
    });
  });

  it("passes ArrayBuffer payloads directly in-process without detaching or cloning", async () => {
    let capturedOnNotification!: (
      method: string,
      params?: unknown,
      transfer?: Transferable[]
    ) => void;
    const adapter: DirectTransportAdapter = {
      handleMessage: vi.fn(),
      setup(_sendResponse, onNotification) {
        capturedOnNotification = onNotification;
      },
    };

    const transport = createDirectTransport(adapter);
    const listener = vi.fn();
    transport.on(listener);

    const requestBuffer = new ArrayBuffer(16);
    transport.postMessage(
      { buffer: requestBuffer, id: 1, jsonrpc: "2.0", method: "test" },
      [requestBuffer]
    );
    await Promise.resolve();

    expect(requestBuffer.byteLength).toBe(16);
    expect(adapter.handleMessage).toHaveBeenCalledWith(
      expect.objectContaining({ buffer: requestBuffer })
    );
    const receivedRequest = (adapter.handleMessage as ReturnType<typeof vi.fn>)
      .mock.calls[0][0] as { buffer: ArrayBuffer };
    expect(receivedRequest.buffer).toBe(requestBuffer);

    const batchBuffer = new ArrayBuffer(24);
    const delivery = waitForNextTransportMessage(transport);
    capturedOnNotification(
      "ENGINE.OUTPUT_BATCH",
      { buffer: batchBuffer, byteLength: 24, count: 0 },
      [batchBuffer]
    );
    await delivery;

    expect(batchBuffer.byteLength).toBe(24);
    const receivedEvent = listener.mock.calls[0][0] as {
      data: { params: { buffer: ArrayBuffer } };
    };
    expect(receivedEvent.data.params.buffer).toBe(batchBuffer);
  });

  it("routes adapter input requests to subscribed listeners", async () => {
    let capturedSendRequest!: (
      method: string,
      id: string | number,
      params?: unknown
    ) => void;
    const adapter: DirectTransportAdapter = {
      handleMessage: vi.fn(),
      setup(_sendResponse, _onNotification, sendRequest) {
        if (sendRequest) {
          capturedSendRequest = sendRequest;
        }
      },
    };

    const transport = createDirectTransport(adapter);
    const listener = vi.fn();
    transport.on(listener);
    const delivery = waitForNextTransportMessage(transport);

    capturedSendRequest("engine.input_request", "req-1", { prompt: "Name:" });
    await delivery;

    expect(listener).toHaveBeenCalledWith({
      data: {
        id: "req-1",
        jsonrpc: "2.0",
        method: "engine.input_request",
        params: { prompt: "Name:" },
      },
    });
  });

  it("invokes adapter dispose and clears listeners on terminate", async () => {
    let capturedSendResponse!: (response: JsonRpcOkResponse) => void;
    const adapter: DirectTransportAdapter = {
      dispose: vi.fn(),
      handleMessage: vi.fn(),
      setup(sendResponse) {
        capturedSendResponse = sendResponse;
      },
    };

    const transport = createDirectTransport(adapter);
    const listener = vi.fn();
    transport.on(listener);
    transport.terminate();

    expect(adapter.dispose).toHaveBeenCalled();

    capturedSendResponse({ id: 1, jsonrpc: "2.0", result: { late: true } });
    await flushDirectTransportQueue();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("toRpcTransport", () => {
  it("returns transport as-is if already an RpcTransport", () => {
    const existingTransport: RpcTransport = {
      on: vi.fn(() => () => {
        /* noop */
      }),
      postMessage: vi.fn(),
    };

    expect(toRpcTransport(existingTransport)).toBe(existingTransport);
  });

  it("wraps worker into WorkerTransport if Worker is provided", () => {
    const mockWorker = {
      onmessage: null,
      postMessage: vi.fn(),
      terminate: vi.fn(),
    } as unknown as Worker;

    const transport = toRpcTransport(mockWorker);
    expect(transport).toBeDefined();
    expect(typeof transport.postMessage).toBe("function");
    expect(typeof transport.on).toBe("function");
  });
});

describe("transport seam promise resolution", () => {
  it("rejects pending promises cleanly with a protocol error when malformed response envelope is received", async () => {
    let capturedSendResponse!: (
      response: JsonRpcOkResponse | JsonRpcFailResponse
    ) => void;
    const adapter: DirectTransportAdapter = {
      handleMessage: vi.fn(),
      setup(sendResponse) {
        capturedSendResponse = sendResponse;
      },
    };

    const registry = new PromiseRegistry();
    const transport = createDirectTransport(adapter);
    const bus = new MessageBus(transport, {
      onFail: (response) => {
        registry.reject(response.id, response.error);
      },
    });

    const [promise] = registry.register(1);

    // Send malformed response envelope through transport seam
    capturedSendResponse({
      error: { code: -32_600, message: "fail" },
      id: 1,
      jsonrpc: "2.0",
      result: { invalid: "dual payload" },
    } as unknown as JsonRpcOkResponse);

    await expect(promise).rejects.toEqual({
      code: -32_600,
      message: "Protocol error: malformed response envelope",
    });

    bus.terminate();
    transport.terminate();
  });
});
