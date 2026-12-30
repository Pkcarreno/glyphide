import { EngineMethod } from "@glyphide/rpc-protocol/constants";
import type { EngineOutputBatchPayload } from "@glyphide/rpc-protocol/types";
import { afterEach, describe, expect, it, vi } from "vitest";

interface CapturedPostMessage {
  message: unknown;
  transfer?: Transferable[];
}

describe("micropython-worker", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("forwards transfer lists for ENGINE.OUTPUT_BATCH and omits them for RPC responses", async () => {
    const calls: CapturedPostMessage[] = [];
    const waiters = new Map<number, () => void>();
    const waitForId = (id: number) =>
      new Promise<void>((resolve) => {
        if (
          calls.some((call) => (call.message as { id?: unknown }).id === id)
        ) {
          resolve();
          return;
        }
        waiters.set(id, resolve);
      });
    const fakeSelf = {
      onmessage: null as ((event: MessageEvent) => void) | null,
      postMessage: vi.fn((message: unknown, transfer?: Transferable[]) => {
        calls.push({ message, transfer });
        const { id } = message as { id?: number };
        if (typeof id === "number") {
          const resolve = waiters.get(id);
          if (resolve) {
            waiters.delete(id);
            resolve();
          }
        }
      }),
    };
    vi.stubGlobal("self", fakeSelf);

    await import("./micropython-worker.ts");

    expect(fakeSelf.onmessage).toBeTypeOf("function");

    const initDone = waitForId(1);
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

    const runDone = waitForId(2);
    fakeSelf.onmessage?.({
      data: {
        id: 2,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "print('worker-batch')" },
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
