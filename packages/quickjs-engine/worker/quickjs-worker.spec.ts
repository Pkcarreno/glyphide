import { EngineMethod } from "@glyphide/rpc-protocol/constants";
import type { EngineOutputBatchPayload } from "@glyphide/rpc-protocol/types";
import { afterEach, describe, expect, it, vi } from "vitest";

interface CapturedPostMessage {
  message: unknown;
  transfer?: Transferable[];
}

describe("quickjs-worker", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("forwards transfer lists for ENGINE.OUTPUT_BATCH and omits them for RPC responses", async () => {
    const calls: CapturedPostMessage[] = [];
    const pendingResponses = new Map<unknown, () => void>();
    const waitForMessageId = (id: unknown) =>
      new Promise<void>((resolve) => {
        pendingResponses.set(id, resolve);
      });

    const fakeSelf = {
      onmessage: null as ((event: MessageEvent) => void) | null,
      postMessage: vi.fn((message: unknown, transfer?: Transferable[]) => {
        calls.push({ message, transfer });
        const messageId = (message as { id?: unknown }).id;
        const resolver = pendingResponses.get(messageId);
        if (resolver) {
          pendingResponses.delete(messageId);
          resolver();
        }
      }),
    };
    vi.stubGlobal("self", fakeSelf);

    await import("./quickjs-worker.ts");

    expect(fakeSelf.onmessage).toBeTypeOf("function");

    const initDone = waitForMessageId(1);
    fakeSelf.onmessage?.({
      data: {
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
        params: {},
      },
    } as MessageEvent);

    await initDone;

    const initResponse = calls.find(
      (call) => (call.message as { id?: unknown }).id === 1
    );
    expect(initResponse).toBeDefined();
    expect(initResponse?.transfer).toBeUndefined();

    calls.length = 0;

    const runDone = waitForMessageId(2);
    fakeSelf.onmessage?.({
      data: {
        id: 2,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "console.log('worker-batch');" },
      },
    } as MessageEvent);

    await runDone;

    const batchCall = calls.find(
      (call) =>
        (call.message as { method?: unknown }).method ===
        EngineMethod.OutputBatch
    );
    const runResponse = calls.find(
      (call) => (call.message as { id?: unknown }).id === 2
    );

    expect(batchCall).toBeDefined();
    expect(runResponse).toBeDefined();
    if (!(batchCall && runResponse)) {
      throw new Error("Expected batch notification and run response");
    }
    const { params } = batchCall.message as {
      params: EngineOutputBatchPayload;
    };
    expect(batchCall.transfer).toEqual([params.buffer]);
    expect(runResponse.transfer).toBeUndefined();
    expect(calls.indexOf(batchCall)).toBeLessThan(calls.indexOf(runResponse));
  });
});
