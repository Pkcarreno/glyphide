/**
 * Unit tests for EngineOrchestrator and PromiseRegistry.
 */

import { EngineMethod } from "@glyphide/rpc-protocol/constants";
import type {
  EngineOutputPayload,
  JsonRpcRequest,
} from "@glyphide/rpc-protocol/types";
import { describe, expect, it, vi } from "vitest";
import { EngineOrchestrator } from "./orchestrator.ts";
import { PromiseRegistry } from "./promise-registry.ts";
import type { RpcTransport, RpcTransportMessageHandler } from "./transport.ts";

function createTestTransport() {
  const listeners = new Set<RpcTransportMessageHandler>();
  const posted: JsonRpcRequest[] = [];
  const terminate = vi.fn(() => {
    listeners.clear();
  });

  const transport: RpcTransport = {
    on(handler: RpcTransportMessageHandler) {
      listeners.add(handler);
      return () => {
        listeners.delete(handler);
      };
    },
    postMessage(message: unknown) {
      posted.push(message as JsonRpcRequest);
    },
    terminate,
  };

  return {
    deliver(data: unknown) {
      const envelope = { data };
      for (const listener of listeners) {
        listener(envelope);
      }
    },
    posted,
    terminate,
    transport,
  };
}

const VALID_INIT_CAPABILITIES = {
  id: "test",
  isInterruptible: true,
  isStateful: true,
  supportedLanguages: ["javascript"],
  timeout: 30_000,
};

describe("EngineOrchestrator", () => {
  describe("constructor", () => {
    it("creates with default config", () => {
      const orchestrator = new EngineOrchestrator({});
      expect(orchestrator).toBeDefined();
    });

    it("accepts custom events", () => {
      const onOutput = () => {
        /* noop */
      };
      const onEngineReady = () => {
        /* noop */
      };

      const orchestrator = new EngineOrchestrator({
        events: { onEngineReady, onOutput },
      });

      expect(orchestrator).toBeDefined();
    });
  });

  describe("init", () => {
    it("throws if createWorker is not provided", async () => {
      const orchestrator = new EngineOrchestrator({
        useWorker: true,
      });

      await expect(orchestrator.init()).rejects.toThrow(
        "createWorker factory not provided"
      );
    });

    it("falls back to default timeout when engine init result omits timeout property", async () => {
      let capturedOnMessage: ((ev: MessageEvent) => void) | null = null;
      const mockWorker = {
        set onmessage(handler: ((ev: MessageEvent) => void) | null) {
          capturedOnMessage = handler;
        },
        postMessage: (data: unknown) => {
          const msg = data as JsonRpcRequest;
          if (msg.method === EngineMethod.Init) {
            capturedOnMessage?.({
              data: {
                id: msg.id,
                jsonrpc: "2.0",
                result: {
                  id: "test",
                  isInterruptible: true,
                  isStateful: true,
                  supportedLanguages: ["javascript"],
                  // timeout intentionally omitted
                },
              },
            } as MessageEvent);
          } else if (msg.method === EngineMethod.Run) {
            capturedOnMessage?.({
              data: {
                id: msg.id,
                jsonrpc: "2.0",
                result: null,
              },
            } as MessageEvent);
          }
        },
        terminate: vi.fn(),
      } as unknown as Worker;

      const orchestrator = new EngineOrchestrator({
        createWorker: () => mockWorker,
        useWorker: true,
      });

      const initResult = await orchestrator.init();
      expect(initResult.id).toBe("test");

      // Verify run executes without throwing instant timeout
      await expect(
        orchestrator.run("console.log('hi');")
      ).resolves.toBeUndefined();
    });
  });

  describe("input requests", () => {
    it("safely handles input requests with missing or non-object params without throwing", async () => {
      let capturedOnMessage: ((ev: MessageEvent) => void) | null = null;
      const emitMessage = (data: unknown) => {
        (capturedOnMessage as ((ev: MessageEvent) => void) | null)?.({
          data,
        } as MessageEvent);
      };
      let lastPostedMessage: unknown = null;
      const mockWorker = {
        set onmessage(handler: ((ev: MessageEvent) => void) | null) {
          capturedOnMessage = handler;
        },
        postMessage: (data: unknown) => {
          lastPostedMessage = data;
          const msg = data as JsonRpcRequest;
          if (msg.method === EngineMethod.Init) {
            emitMessage({
              id: msg.id,
              jsonrpc: "2.0",
              result: {
                id: "test",
                isInterruptible: true,
                isStateful: true,
                supportedLanguages: ["javascript"],
                timeout: 30_000,
              },
            });
          }
        },
        terminate: vi.fn(),
      } as unknown as Worker;

      const receivedPrompts: string[] = [];
      const orchestrator = new EngineOrchestrator({
        createWorker: () => mockWorker,
        events: {
          onInputRequest: (prompt, reply) => {
            receivedPrompts.push(prompt);
            reply("user-response");
          },
        },
        useWorker: true,
      });

      await orchestrator.init();

      // Emit input request with undefined params
      emitMessage({
        id: "req-1",
        jsonrpc: "2.0",
        method: EngineMethod.InputRequest,
      });

      expect(receivedPrompts).toEqual([""]);
      expect(lastPostedMessage).toEqual({
        id: "req-1",
        jsonrpc: "2.0",
        result: { value: "user-response" },
      });

      // Emit input request with null params
      emitMessage({
        id: "req-2",
        jsonrpc: "2.0",
        method: EngineMethod.InputRequest,
        params: null,
      });

      expect(receivedPrompts).toEqual(["", ""]);
      expect(lastPostedMessage).toEqual({
        id: "req-2",
        jsonrpc: "2.0",
        result: { value: "user-response" },
      });

      // Emit input request with invalid prompt type
      emitMessage({
        id: "req-3",
        jsonrpc: "2.0",
        method: EngineMethod.InputRequest,
        params: { prompt: 123 },
      });

      expect(receivedPrompts).toEqual(["", "", ""]);
      expect(lastPostedMessage).toEqual({
        id: "req-3",
        jsonrpc: "2.0",
        result: { value: "user-response" },
      });
    });
  });

  describe("malformed response envelopes", () => {
    it("rejects pending promises cleanly with a protocol error rather than hanging", async () => {
      let capturedOnMessage: ((ev: MessageEvent) => void) | null = null;
      const mockWorker = {
        set onmessage(handler: ((ev: MessageEvent) => void) | null) {
          capturedOnMessage = handler;
        },
        postMessage: (data: unknown) => {
          const msg = data as JsonRpcRequest;
          if (msg.method === EngineMethod.Init) {
            capturedOnMessage?.({
              data: {
                id: msg.id,
                jsonrpc: "2.0",
                result: {
                  id: "test",
                  isInterruptible: true,
                  isStateful: true,
                  supportedLanguages: ["javascript"],
                  timeout: 30_000,
                },
              },
            } as MessageEvent);
          } else if (msg.method === EngineMethod.Run) {
            // Emit malformed response envelope (dual result and error)
            capturedOnMessage?.({
              data: {
                error: { code: -32_600, message: "Execution error" },
                id: msg.id,
                jsonrpc: "2.0",
                result: { ok: true },
              },
            } as MessageEvent);
          }
        },
        terminate: vi.fn(),
      } as unknown as Worker;

      const orchestrator = new EngineOrchestrator({
        createWorker: () => mockWorker,
        useWorker: true,
      });

      await orchestrator.init();

      await expect(orchestrator.run("test();")).rejects.toThrow(
        "Protocol error: malformed response envelope"
      );
    });
  });

  describe("terminate", () => {
    it("cleans up without throwing when not initialized", () => {
      const orchestrator = new EngineOrchestrator({});
      expect(() => orchestrator.terminate()).not.toThrow();
    });
  });

  describe("interrupt", () => {
    it("terminates a freezing worker, rejects pending runs, emits system event, and respawns", async () => {
      const mockWorkerFactory = () => {
        return {
          set onmessage(handler: ((ev: MessageEvent) => void) | null) {
            mockWorkerFactory.currentOnMessage = handler;
          },
          postMessage: (data: unknown) => {
            const msg = data as JsonRpcRequest;
            // Simulate instant successful Init so the orchestrator is ready
            if (msg.method === EngineMethod.Init) {
              mockWorkerFactory.currentOnMessage?.({
                data: {
                  id: msg.id,
                  jsonrpc: "2.0",
                  result: {
                    id: "test",
                    isInterruptible: true,
                    isStateful: true,
                    supportedLanguages: ["javascript"],
                    timeout: 30_000,
                  },
                },
              } as MessageEvent);
            }
            // For EngineMethod.Run, we do nothing to simulate a FREEZE
          },
          terminate: () => {
            /* noop */
          },
        } as unknown as Worker;
      };

      mockWorkerFactory.currentOnMessage = null as
        | ((ev: MessageEvent) => void)
        | null;

      const systemOutputs: EngineOutputPayload[] = [];
      const orchestrator = new EngineOrchestrator({
        createWorker: mockWorkerFactory,
        events: {
          onOutput: (payload) => {
            if (payload.type === "system") {
              systemOutputs.push(payload);
            }
          },
        },
        useWorker: true,
      });

      await orchestrator.init();

      const runPromise = orchestrator.run("while(true);");

      await orchestrator.interrupt();

      await expect(runPromise).rejects.toThrow("Worker terminated");
      expect(systemOutputs).toContainEqual({
        data: "Execution interrupted",
        type: "system",
      });
    });
  });

  describe("engine-to-host payload validation", () => {
    it("drops malformed ENGINE.OUTPUT notifications silently while delivering valid payloads", async () => {
      const seam = createTestTransport();
      const received: EngineOutputPayload[] = [];
      const orchestrator = new EngineOrchestrator({
        createTransport: () => seam.transport,
        events: {
          onOutput: (payload) => {
            received.push(payload);
          },
        },
      });

      const initPromise = orchestrator.init();
      seam.deliver({
        id: seam.posted[0].id,
        jsonrpc: "2.0",
        result: VALID_INIT_CAPABILITIES,
      });
      await initPromise;

      const inherited = Object.create({ type: "log" });
      inherited.data = "inherited";

      // Malformed output payloads
      seam.deliver({
        jsonrpc: "2.0",
        method: EngineMethod.Output,
        params: null,
      });
      seam.deliver({
        jsonrpc: "2.0",
        method: EngineMethod.Output,
        params: "raw string",
      });
      seam.deliver({
        jsonrpc: "2.0",
        method: EngineMethod.Output,
        params: { data: "missing type" },
      });
      seam.deliver({
        jsonrpc: "2.0",
        method: EngineMethod.Output,
        params: { data: "bad type", type: 42 },
      });
      seam.deliver({
        jsonrpc: "2.0",
        method: EngineMethod.Output,
        params: inherited,
      });

      expect(received).toEqual([]);

      // Valid output payload still delivered
      seam.deliver({
        jsonrpc: "2.0",
        method: EngineMethod.Output,
        params: { data: "hello", type: "stdout" },
      });
      expect(received).toEqual([{ data: "hello", type: "stdout" }]);

      orchestrator.terminate();
    });

    it("rejects init when engine result fails capability validation", async () => {
      const invalidResults = [
        null,
        "ready",
        { id: "missing-fields" },
        {
          id: "bad-langs",
          isInterruptible: true,
          isStateful: true,
          supportedLanguages: [123],
        },
      ];

      await Promise.all(
        invalidResults.map(async (invalidResult) => {
          const seam = createTestTransport();
          const orchestrator = new EngineOrchestrator({
            createTransport: () => seam.transport,
          });

          const initPromise = orchestrator.init();
          const [initReq] = seam.posted;
          seam.deliver({
            id: initReq.id,
            jsonrpc: "2.0",
            result: invalidResult,
          });

          await expect(initPromise).rejects.toThrow(
            "Init failed: Protocol error: invalid engine capabilities"
          );
          orchestrator.terminate();
        })
      );
    });
  });

  describe("cooperative Abort via AbortSignal", () => {
    it("rejects pre-aborted init immediately with unwrapped reason without spawning transport", async () => {
      const createTransport = vi.fn(() => createTestTransport().transport);
      const orchestrator = new EngineOrchestrator({ createTransport });
      const controller = new AbortController();
      const customReason = new DOMException(
        "Cancelled before init",
        "AbortError"
      );
      controller.abort(customReason);

      await expect(
        orchestrator.init(
          { language: "javascript" },
          { signal: controller.signal }
        )
      ).rejects.toBe(customReason);
      expect(createTransport).not.toHaveBeenCalled();
    });

    it("rejects pre-aborted run and reset without sending messages", async () => {
      const seam = createTestTransport();
      const orchestrator = new EngineOrchestrator({
        createTransport: () => seam.transport,
      });

      const initPromise = orchestrator.init();
      seam.deliver({
        id: seam.posted[0].id,
        jsonrpc: "2.0",
        result: VALID_INIT_CAPABILITIES,
      });
      await initPromise;

      const controller = new AbortController();
      const reason = new DOMException("Pre-aborted", "AbortError");
      controller.abort(reason);

      await expect(
        orchestrator.reset({ signal: controller.signal })
      ).rejects.toBe(reason);
      await expect(
        orchestrator.run("1 + 1", { signal: controller.signal })
      ).rejects.toBe(reason);

      expect(seam.posted).toHaveLength(1);
      expect(seam.terminate).not.toHaveBeenCalled();
      orchestrator.terminate();
    });

    it("aborts in-flight run and reset cleanly without triggering interrupt and ignores late replies", async () => {
      const seam = createTestTransport();
      const orchestrator = new EngineOrchestrator({
        createTransport: () => seam.transport,
      });

      const initPromise = orchestrator.init();
      seam.deliver({
        id: seam.posted[0].id,
        jsonrpc: "2.0",
        result: VALID_INIT_CAPABILITIES,
      });
      await initPromise;

      // Abort in-flight reset
      const resetController = new AbortController();
      const resetReason = new DOMException("Reset aborted", "AbortError");
      const resetPromise = orchestrator.reset({
        signal: resetController.signal,
      });
      const [, resetRequest] = seam.posted;
      resetController.abort(resetReason);

      await expect(resetPromise).rejects.toBe(resetReason);
      expect(seam.terminate).not.toHaveBeenCalled();

      // Late reply for aborted reset is silently ignored
      seam.deliver({
        id: resetRequest.id,
        jsonrpc: "2.0",
        result: { reset: true },
      });

      // Abort in-flight run
      const runController = new AbortController();
      const runReason = new DOMException("Run aborted", "AbortError");
      const runPromise = orchestrator.run("slow();", {
        signal: runController.signal,
      });
      const [, , runRequest] = seam.posted;
      runController.abort(runReason);

      await expect(runPromise).rejects.toBe(runReason);
      expect(seam.terminate).not.toHaveBeenCalled();

      // Late reply for aborted run is silently ignored and subsequent run succeeds
      seam.deliver({
        id: runRequest.id,
        jsonrpc: "2.0",
        result: { executed: true },
      });

      const nextRunPromise = orchestrator.run("2 + 2");
      const [, , , nextRunRequest] = seam.posted;
      seam.deliver({
        id: nextRunRequest.id,
        jsonrpc: "2.0",
        result: { executed: true },
      });
      await expect(nextRunPromise).resolves.toBeUndefined();

      orchestrator.terminate();
    });

    it("aborts run while awaiting background recovery without breaking recovery", async () => {
      const seams: ReturnType<typeof createTestTransport>[] = [];
      const orchestrator = new EngineOrchestrator({
        createTransport: () => {
          const seam = createTestTransport();
          seams.push(seam);
          return seam.transport;
        },
      });

      // Initial init on transport #0
      const initPromise = orchestrator.init();
      seams[0].deliver({
        id: seams[0].posted[0].id,
        jsonrpc: "2.0",
        result: VALID_INIT_CAPABILITIES,
      });
      await initPromise;

      // Start interrupt (spawns transport #1 and waits for respawn INIT)
      const interruptPromise = orchestrator.interrupt();
      expect(seams).toHaveLength(2);
      const [, respawnSeam] = seams;
      const [respawnInitReq] = respawnSeam.posted;
      expect(respawnInitReq.method).toBe(EngineMethod.Init);

      // Start run while recovery is still pending, then abort it
      const controller = new AbortController();
      const abortReason = new DOMException(
        "Aborted during recovery",
        "AbortError"
      );
      const runDuringRecovery = orchestrator.run("after_recovery();", {
        signal: controller.signal,
      });
      controller.abort(abortReason);

      await expect(runDuringRecovery).rejects.toBe(abortReason);
      // No RUN request should have been dispatched on transport #1
      expect(respawnSeam.posted).toHaveLength(1);

      // Complete background recovery and verify orchestrator stays healthy
      respawnSeam.deliver({
        id: respawnInitReq.id,
        jsonrpc: "2.0",
        result: VALID_INIT_CAPABILITIES,
      });
      await interruptPromise;

      const healthyRun = orchestrator.run("1 + 1");
      const [, healthyReq] = respawnSeam.posted;
      expect(healthyReq.method).toBe(EngineMethod.Run);
      respawnSeam.deliver({
        id: healthyReq.id,
        jsonrpc: "2.0",
        result: { executed: true },
      });
      await expect(healthyRun).resolves.toBeUndefined();

      orchestrator.terminate();
    });
  });
});

describe("PromiseRegistry", () => {
  it("registers and resolves a promise", async () => {
    const registry = new PromiseRegistry();

    const [promise, resolve] = registry.register<number>(1);
    resolve(42);

    expect(registry.size).toBe(0);

    await expect(promise).resolves.toBe(42);
  });

  it("clears all pending promises", async () => {
    const registry = new PromiseRegistry();

    const [p1] = registry.register(1);
    const [p2] = registry.register(2);
    const [p3] = registry.register(3);

    expect(registry.size).toBe(3);

    registry.clear();
    expect(registry.size).toBe(0);

    await expect(p1).rejects.toThrow("Worker terminated");
    await expect(p2).rejects.toThrow("Worker terminated");
    await expect(p3).rejects.toThrow("Worker terminated");
  });

  it("resolves specific id without affecting others", async () => {
    const registry = new PromiseRegistry();

    const [promise1, resolve1] = registry.register<number>(1);
    const [promise2] = registry.register<number>(2);
    const [promise3] = registry.register<number>(3);

    expect(registry.size).toBe(3);
    resolve1(42);
    await expect(promise1).resolves.toBe(42);
    expect(registry.size).toBe(2);

    registry.clear();

    await expect(promise2).rejects.toThrow("Worker terminated");
    await expect(promise3).rejects.toThrow("Worker terminated");
  });
});
