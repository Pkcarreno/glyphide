import { EngineMethod } from "@glyphide/rpc-protocol/constants";
import type {
  JsonRpcFailResponse,
  JsonRpcNotification,
  JsonRpcOkResponse,
  JsonRpcRequest,
} from "@glyphide/rpc-protocol/types";
import { describe, expect, it, vi } from "vitest";
import { MessageBus } from "./message-bus.ts";
import type { RpcTransport, RpcTransportMessageHandler } from "./transport.ts";

describe("MessageBus", () => {
  function createFakeTransport(): {
    emit: (data: unknown) => void;
    listenerCount: () => number;
    transport: RpcTransport;
  } {
    const listeners = new Set<RpcTransportMessageHandler>();
    const transport: RpcTransport = {
      on: vi.fn((handler: RpcTransportMessageHandler) => {
        listeners.add(handler);
        return () => {
          listeners.delete(handler);
        };
      }),
      postMessage: vi.fn(),
      terminate: vi.fn(() => {
        listeners.clear();
      }),
    };

    return {
      emit: (data: unknown) => {
        const envelope = { data };
        for (const listener of listeners) {
          listener(envelope);
        }
      },
      listenerCount: () => listeners.size,
      transport,
    };
  }

  it("subscribes to transport via on() during construction", () => {
    const { listenerCount, transport } = createFakeTransport();
    const bus = new MessageBus(transport, {});

    expect(bus).toBeDefined();
    expect(transport.on).toHaveBeenCalledTimes(1);
    expect(listenerCount()).toBe(1);
  });

  it("sends a typed JSON-RPC 2.0 request through the transport", () => {
    const { transport } = createFakeTransport();
    const bus = new MessageBus(transport, {});

    bus.sendRequest(
      { method: EngineMethod.Init, params: { timeout: 5000 } },
      1
    );

    expect(transport.postMessage).toHaveBeenCalledWith({
      id: 1,
      jsonrpc: "2.0",
      method: EngineMethod.Init,
      params: { timeout: 5000 },
    });
  });

  it("sends a typed JSON-RPC 2.0 notification through the transport", () => {
    const { transport } = createFakeTransport();
    const bus = new MessageBus(transport, {});

    bus.sendNotification({ method: EngineMethod.Interrupt });

    expect(transport.postMessage).toHaveBeenCalledWith({
      jsonrpc: "2.0",
      method: EngineMethod.Interrupt,
      params: undefined,
    });
  });

  it("sends a JSON-RPC 2.0 response through the transport", () => {
    const { transport } = createFakeTransport();
    const bus = new MessageBus(transport, {});

    bus.sendResponse("req-1", { value: "user input" });

    expect(transport.postMessage).toHaveBeenCalledWith({
      id: "req-1",
      jsonrpc: "2.0",
      result: { value: "user input" },
    });
  });

  it("routes incoming ok response directly to onOk", () => {
    const { emit, transport } = createFakeTransport();
    const onOk = vi.fn();
    const onFail = vi.fn();
    const _bus = new MessageBus(transport, { onFail, onOk });

    const okResponse: JsonRpcOkResponse = {
      id: 1,
      jsonrpc: "2.0",
      result: { status: "ready" },
    };
    emit(okResponse);

    expect(onOk).toHaveBeenCalledWith(okResponse);
    expect(onFail).not.toHaveBeenCalled();
  });

  it("routes incoming error response directly to onFail", () => {
    const { emit, transport } = createFakeTransport();
    const onOk = vi.fn();
    const onFail = vi.fn();
    const _bus = new MessageBus(transport, { onFail, onOk });

    const failResponse: JsonRpcFailResponse = {
      error: { code: -32_603, message: "Execution error" },
      id: 1,
      jsonrpc: "2.0",
    };
    emit(failResponse);

    expect(onFail).toHaveBeenCalledWith(failResponse);
    expect(onOk).not.toHaveBeenCalled();
  });

  it("routes incoming engine request directly to onRequest", () => {
    const { emit, transport } = createFakeTransport();
    const onRequest = vi.fn();
    const _bus = new MessageBus(transport, { onRequest });

    const request: JsonRpcRequest = {
      id: "input-1",
      jsonrpc: "2.0",
      method: EngineMethod.InputRequest,
      params: { prompt: "Enter:" },
    };
    emit(request);

    expect(onRequest).toHaveBeenCalledWith(request);
  });

  it("routes incoming notification directly to onNotification", () => {
    const { emit, transport } = createFakeTransport();
    const onNotification = vi.fn();
    const _bus = new MessageBus(transport, { onNotification });

    const notification: JsonRpcNotification = {
      jsonrpc: "2.0",
      method: EngineMethod.Output,
      params: { data: "output text", type: "log" },
    };
    emit(notification);

    expect(onNotification).toHaveBeenCalledWith(notification);

    const batchNotification: JsonRpcNotification = {
      jsonrpc: "2.0",
      method: EngineMethod.OutputBatch,
      params: { buffer: new ArrayBuffer(16), byteLength: 16, count: 0 },
    };
    emit(batchNotification);

    expect(onNotification).toHaveBeenCalledWith(batchNotification);
  });

  it("rejects notifications with own or inherited id members on the notification fast path", () => {
    const { emit, transport } = createFakeTransport();
    const handlers = {
      onFail: vi.fn(),
      onNotification: vi.fn(),
      onOk: vi.fn(),
      onRequest: vi.fn(),
    };
    const _bus = new MessageBus(transport, handlers);

    emit({
      id: undefined,
      jsonrpc: "2.0",
      method: EngineMethod.OutputBatch,
    });

    const prototypeWithId = { id: 99 };
    const inheritedIdNotification = Object.create(prototypeWithId) as Record<
      string,
      unknown
    >;
    inheritedIdNotification.jsonrpc = "2.0";
    inheritedIdNotification.method = EngineMethod.Output;
    emit(inheritedIdNotification);

    expect(handlers.onNotification).not.toHaveBeenCalled();
    expect(handlers.onRequest).not.toHaveBeenCalled();
    expect(handlers.onOk).not.toHaveBeenCalled();
    expect(handlers.onFail).not.toHaveBeenCalled();
  });

  it("filters out non-RPC messages at the transport seam", () => {
    const { emit, transport } = createFakeTransport();
    const handlers = {
      onFail: vi.fn(),
      onNotification: vi.fn(),
      onOk: vi.fn(),
      onRequest: vi.fn(),
    };
    const _bus = new MessageBus(transport, handlers);

    emit({ type: "worker-ready" });
    emit("plain-text-message");
    emit(12_345);
    emit(null);
    emit(undefined);
    emit({ foo: "bar" });
    emit([]);

    expect(handlers.onOk).not.toHaveBeenCalled();
    expect(handlers.onFail).not.toHaveBeenCalled();
    expect(handlers.onRequest).not.toHaveBeenCalled();
    expect(handlers.onNotification).not.toHaveBeenCalled();
  });

  it("filters out notifications and requests failing JSON-RPC 2.0 validation", () => {
    const { emit, transport } = createFakeTransport();
    const handlers = {
      onFail: vi.fn(),
      onNotification: vi.fn(),
      onOk: vi.fn(),
      onRequest: vi.fn(),
    };
    const _bus = new MessageBus(transport, handlers);

    // Missing jsonrpc member
    emit({ method: "engine.output", params: { data: "test" } });
    emit({ id: 1, method: "engine.init" });

    // Invalid jsonrpc version
    emit({ jsonrpc: "1.0", method: "engine.output" });
    emit({ id: 1, jsonrpc: "1.0", method: "engine.init" });

    // Non-string method
    emit({ jsonrpc: "2.0", method: 123 });

    expect(handlers.onOk).not.toHaveBeenCalled();
    expect(handlers.onFail).not.toHaveBeenCalled();
    expect(handlers.onRequest).not.toHaveBeenCalled();
    expect(handlers.onNotification).not.toHaveBeenCalled();
  });

  it("routes malformed response envelopes as protocol errors to onFail", () => {
    const { emit, transport } = createFakeTransport();
    const onFail = vi.fn();
    const _bus = new MessageBus(transport, { onFail });

    // Dual result and error
    emit({
      error: { code: -32_600, message: "failed" },
      id: 1,
      jsonrpc: "2.0",
      result: { ready: true },
    });

    expect(onFail).toHaveBeenCalledWith({
      error: {
        code: -32_600,
        message: "Protocol error: malformed response envelope",
      },
      id: 1,
      jsonrpc: "2.0",
    });

    // Malformed error member (string instead of object)
    emit({
      error: "raw error string",
      id: 2,
      jsonrpc: "2.0",
    });

    expect(onFail).toHaveBeenCalledWith({
      error: {
        code: -32_600,
        message: "Protocol error: malformed response envelope",
      },
      id: 2,
      jsonrpc: "2.0",
    });
  });

  it("unsubscribes from transport when terminated", () => {
    const { emit, listenerCount, transport } = createFakeTransport();
    const onNotification = vi.fn();
    const bus = new MessageBus(transport, { onNotification });

    expect(listenerCount()).toBe(1);
    bus.terminate();
    expect(listenerCount()).toBe(0);

    emit({
      jsonrpc: "2.0",
      method: EngineMethod.Output,
      params: { data: "after terminate", type: "log" },
    });
    expect(onNotification).not.toHaveBeenCalled();
  });
});
