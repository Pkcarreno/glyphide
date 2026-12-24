import {
  DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
  EngineMethod,
  MAX_OUTPUT_MEMORY_BYTES,
} from "@glyphide/rpc-protocol/constants";
import { isEngineOutputBatchPayload } from "@glyphide/rpc-protocol/guards";
import {
  decodeOutputBatch,
  OutputEncoding,
  readOutputBatchRecords,
} from "@glyphide/rpc-protocol/output-batch";
import type {
  EngineOutputBatchPayload,
  JsonRpcRequest,
} from "@glyphide/rpc-protocol/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MicropythonEngineAdapter } from "./micropython-adapter.ts";

describe("MicropythonEngineAdapter", () => {
  let adapter: MicropythonEngineAdapter;
  let sendResponse: ReturnType<typeof vi.fn>;
  let onNotification: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    adapter = new MicropythonEngineAdapter();
    sendResponse = vi.fn();
    onNotification = vi.fn();
    adapter.setup(sendResponse, onNotification);
  });

  it("should initialize successfully and echo default maxOutputMemory", async () => {
    const request: JsonRpcRequest = {
      id: 1,
      jsonrpc: "2.0",
      method: EngineMethod.Init,
      params: {},
    };

    adapter.handleMessage(request);

    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 1,
        result: expect.objectContaining({
          id: "micropython",
          maxOutputMemory: DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
        }),
      })
    );
  });

  it("validates maxOutputMemory during INIT without poisoning prior config", async () => {
    adapter.handleMessage({
      id: "init-valid",
      jsonrpc: "2.0",
      method: EngineMethod.Init,
      params: { maxOutputMemory: 16 * 1024 * 1024 },
    });
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(sendResponse).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: "init-valid",
        result: expect.objectContaining({
          maxOutputMemory: 16 * 1024 * 1024,
        }),
      })
    );

    const invalidValues: unknown[] = [
      0,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      MAX_OUTPUT_MEMORY_BYTES + 1,
      "16mb",
      null,
    ];

    for (const [index, badValue] of invalidValues.entries()) {
      adapter.handleMessage({
        id: `init-bad-${index}`,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
        params: { maxOutputMemory: badValue as number },
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 50));

    for (let index = 0; index < invalidValues.length; index += 1) {
      const badCall = sendResponse.mock.calls.find(
        ([res]) => (res as { id?: unknown }).id === `init-bad-${index}`
      );
      if (!badCall) {
        throw new Error(`Expected response for init-bad-${index}`);
      }
      expect(
        (badCall[0] as { error?: { message: string } }).error?.message
      ).toContain("Invalid maxOutputMemory");
    }

    adapter.handleMessage({
      id: "init-keep",
      jsonrpc: "2.0",
      method: EngineMethod.Init,
      params: { maxOutputMemory: undefined },
    });
    await new Promise((resolve) => setTimeout(resolve, 500));

    const keepCall = sendResponse.mock.calls.find(
      ([res]) => (res as { id?: unknown }).id === "init-keep"
    );
    if (!keepCall) {
      throw new Error("Expected response for init-keep");
    }
    expect(
      (keepCall[0] as { result?: { maxOutputMemory?: number } }).result
        ?.maxOutputMemory
    ).toBe(16 * 1024 * 1024);

    adapter.handleMessage({
      id: "init-max",
      jsonrpc: "2.0",
      method: EngineMethod.Init,
      params: { maxOutputMemory: MAX_OUTPUT_MEMORY_BYTES },
    });
    await new Promise((resolve) => setTimeout(resolve, 500));

    const maxCall = sendResponse.mock.calls.find(
      ([res]) => (res as { id?: unknown }).id === "init-max"
    );
    if (!maxCall) {
      throw new Error("Expected response for init-max");
    }
    expect(
      (maxCall[0] as { result?: { maxOutputMemory?: number } }).result
        ?.maxOutputMemory
    ).toBe(MAX_OUTPUT_MEMORY_BYTES);
  });

  it("should handle reset successfully after init", async () => {
    const initRequest: JsonRpcRequest = {
      id: 1,
      jsonrpc: "2.0",
      method: EngineMethod.Init,
      params: {},
    };

    adapter.handleMessage(initRequest);
    await new Promise((resolve) => setTimeout(resolve, 500));

    const resetRequest: JsonRpcRequest = {
      id: 2,
      jsonrpc: "2.0",
      method: EngineMethod.Reset,
    };

    adapter.handleMessage(resetRequest);
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(sendResponse).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: 2,
        result: expect.objectContaining({
          reset: true,
        }),
      })
    );
  });

  it("should suppress responses when INIT is received as a notification", async () => {
    adapter.handleMessage({
      jsonrpc: "2.0",
      method: EngineMethod.Init,
    } as never);

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(sendResponse).not.toHaveBeenCalled();
  });

  it("should suppress responses when RUN is received as a notification", async () => {
    adapter.handleMessage({
      jsonrpc: "2.0",
      method: EngineMethod.Run,
      params: { code: "print('hello')" },
    } as never);

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(sendResponse).not.toHaveBeenCalled();
  });

  it("should suppress responses when RESET is received as a notification", async () => {
    adapter.handleMessage({
      jsonrpc: "2.0",
      method: EngineMethod.Reset,
    } as never);

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(sendResponse).not.toHaveBeenCalled();
  });

  it("never emits a response envelope with an undefined identifier on valid request", async () => {
    adapter.handleMessage({
      id: 999,
      jsonrpc: "2.0",
      method: EngineMethod.Init,
      params: {},
    });

    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 999,
        jsonrpc: "2.0",
      })
    );
    const [[lastCall]] = sendResponse.mock.calls;
    expect(lastCall.id).toBe(999);
    expect(lastCall.id).not.toBeUndefined();
  });

  it("retains 100% of a 6,000-line stdout burst across transferable PlainUtf8Text batches", async () => {
    const eventOrder: string[] = [];
    const rawBatches: Array<{
      payload: EngineOutputBatchPayload;
      transfer?: Transferable[];
    }> = [];

    adapter.setup(
      (response) => {
        eventOrder.push(`response:${String(response.id)}`);
      },
      (method, params, transfer) => {
        if (
          method === EngineMethod.OutputBatch &&
          isEngineOutputBatchPayload(params)
        ) {
          rawBatches.push({ payload: params, transfer });
          eventOrder.push("batch");
        }
      }
    );

    adapter.handleMessage({
      id: 1,
      jsonrpc: "2.0",
      method: EngineMethod.Init,
      params: {},
    });
    await new Promise((resolve) => setTimeout(resolve, 500));

    eventOrder.length = 0;
    adapter.handleMessage({
      id: 2,
      jsonrpc: "2.0",
      method: EngineMethod.Run,
      params: {
        code: `
for i in range(6000):
    print("line-" + str(i))
`,
      },
    });

    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(rawBatches.length).toBeGreaterThan(1);
    for (const batch of rawBatches) {
      expect(batch.transfer).toEqual([batch.payload.buffer]);
      for (const rawRecord of readOutputBatchRecords(batch.payload)) {
        expect(rawRecord.encoding).toBe(OutputEncoding.PlainUtf8Text);
      }
    }

    const decodedRecords = rawBatches.flatMap((batch) =>
      decodeOutputBatch(batch.payload)
    );
    const stdoutText = decodedRecords
      .filter((record) => record.type === "stdout")
      .map((record) => String(record.data))
      .join("\n");

    expect(decodedRecords).toHaveLength(6000);
    expect(stdoutText).toContain("line-0");
    expect(stdoutText).toContain("line-5999");
    expect(eventOrder.at(-1)).toBe("response:2");
  });

  it("flushes stdout and stderr inline at 64 KB and strictly before RUN error responses", async () => {
    const eventOrder: string[] = [];
    const rawBatches: EngineOutputBatchPayload[] = [];

    adapter.setup(
      (response) => {
        eventOrder.push(
          `response:${response.error ? "error" : "ok"}:${String(response.id)}`
        );
      },
      (method, params) => {
        if (
          method === EngineMethod.OutputBatch &&
          isEngineOutputBatchPayload(params)
        ) {
          rawBatches.push(params);
          eventOrder.push("batch");
        }
      }
    );

    adapter.handleMessage({
      id: 1,
      jsonrpc: "2.0",
      method: EngineMethod.Init,
      params: {},
    });
    await new Promise((resolve) => setTimeout(resolve, 500));

    eventOrder.length = 0;
    adapter.handleMessage({
      id: 2,
      jsonrpc: "2.0",
      method: EngineMethod.Run,
      params: {
        code: `
import sys
chunk = "x" * 40000
print(chunk)
print(chunk)
sys.stderr.write("boom-stderr\\n")
raise ValueError("fail-after-output")
`,
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(rawBatches.length).toBeGreaterThanOrEqual(2);
    expect(rawBatches[0].byteLength).toBeGreaterThanOrEqual(64 * 1024);
    expect(eventOrder.at(-1)).toBe("response:error:2");

    const decoded = rawBatches.flatMap((batch) => decodeOutputBatch(batch));
    expect(
      decoded.some(
        (record) =>
          record.type === "stderr" &&
          String(record.data).includes("boom-stderr")
      )
    ).toBe(true);
  });

  it("amortizes performance.now() checks after 32 emits and flushes after 16 ms", async () => {
    const perfSpy = vi.spyOn(performance, "now").mockReturnValue(100);
    const batches: EngineOutputBatchPayload[] = [];

    adapter.setup(
      () => undefined,
      (method, params) => {
        if (
          method === EngineMethod.OutputBatch &&
          isEngineOutputBatchPayload(params)
        ) {
          batches.push(params);
        }
      }
    );

    try {
      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
        params: {},
      });
      await new Promise((resolve) => setTimeout(resolve, 500));

      perfSpy.mockClear();
      adapter.handleMessage({
        id: 2,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
for i in range(256):
    print(i)
`,
        },
      });

      // Emits 1..32 read the clock; emits 33..256 check every 32 emits (7 reads) => 39 reads total.
      expect(perfSpy.mock.calls.length).toBeLessThanOrEqual(40);
      expect(perfSpy.mock.calls.length).toBeLessThan(256);
      expect(batches).toHaveLength(1);
      expect(batches[0].count).toBe(256);

      // Once a burst enters strided mode, an elapsed >= 16 ms interval flushes on the next check.
      batches.length = 0;
      let calls = 0;
      perfSpy.mockImplementation(() => {
        calls += 1;
        return calls >= 33 ? 120 : 100;
      });
      adapter.handleMessage({
        id: 3,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
for i in range(70):
    print(i)
`,
        },
      });

      expect(batches).toHaveLength(2);
      expect(batches[0].count).toBe(64);
      expect(batches[1].count).toBe(6);
    } finally {
      perfSpy.mockRestore();
    }
  });

  it("flushes sporadic low-volume logs under 32 emits after 16 ms", async () => {
    const perfSpy = vi.spyOn(performance, "now");
    const rawBatches: Array<{
      payload: EngineOutputBatchPayload;
      transfer?: Transferable[];
    }> = [];

    adapter.setup(
      () => undefined,
      (method, params, transfer) => {
        if (
          method === EngineMethod.OutputBatch &&
          isEngineOutputBatchPayload(params)
        ) {
          rawBatches.push({ payload: params, transfer });
        }
      }
    );

    try {
      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
        params: {},
      });
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Sub-case 1: emits spaced >= 16 ms apart flush [2, 1, 1] without waiting for 32 emits.
      const spacedTimesMs = [100, 120, 140, 160];
      let spacedCallIndex = 0;
      perfSpy.mockImplementation(() => {
        const nextTime =
          spacedTimesMs[Math.min(spacedCallIndex, spacedTimesMs.length - 1)];
        spacedCallIndex += 1;
        return nextTime;
      });

      adapter.handleMessage({
        id: 2,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
print("a")
print("b")
print("c")
print("d")
`,
        },
      });

      expect(rawBatches.map((batch) => batch.payload.count)).toEqual([2, 1, 1]);
      for (const batch of rawBatches) {
        expect(batch.transfer).toEqual([batch.payload.buffer]);
      }
      expect(
        rawBatches
          .flatMap((batch) => decodeOutputBatch(batch.payload))
          .map((record) => record.data)
      ).toEqual(["a", "b", "c", "d"]);

      // Sub-case 2: a small burst (< 32 emits) flushes as soon as the clock jumps >= 16 ms.
      rawBatches.length = 0;
      let burstCallCount = 0;
      perfSpy.mockImplementation(() => {
        burstCallCount += 1;
        return burstCallCount >= 6 ? 120 : 100;
      });

      adapter.handleMessage({
        id: 3,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
for i in range(7):
    print(i)
`,
        },
      });

      expect(rawBatches.map((batch) => batch.payload.count)).toEqual([6, 1]);
    } finally {
      perfSpy.mockRestore();
    }

    // Sub-case 3: real monotonic elapsed time with MicroPython time.ticks_ms().
    rawBatches.length = 0;
    adapter.handleMessage({
      id: 4,
      jsonrpc: "2.0",
      method: EngineMethod.Run,
      params: {
        code: `
import time
def wait_ms(duration):
    start = time.ticks_ms()
    while time.ticks_diff(time.ticks_ms(), start) < duration:
        pass
print("first")
wait_ms(25)
print("second")
wait_ms(25)
print("third")
`,
      },
    });

    expect(rawBatches.length).toBeGreaterThanOrEqual(2);
    for (const batch of rawBatches) {
      expect(batch.transfer).toEqual([batch.payload.buffer]);
    }
    expect(
      rawBatches
        .flatMap((batch) => decodeOutputBatch(batch.payload))
        .map((record) => record.data)
    ).toEqual(["first", "second", "third"]);
  });

  it("executes python code containing comments and functions cleanly", async () => {
    adapter.handleMessage({
      id: 10,
      jsonrpc: "2.0",
      method: EngineMethod.Init,
      params: {},
    });

    await new Promise((resolve) => setTimeout(resolve, 500));

    adapter.handleMessage({
      id: 11,
      jsonrpc: "2.0",
      method: EngineMethod.Run,
      params: {
        code: `# Comment here
print("Hello", "MicroPython", 42)
def greet(name="world"):
    return "Hello, " + name
print(greet())
`,
      },
    });

    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 11,
        result: { executed: true, value: "undefined" },
      })
    );

    onNotification.mockClear();
    adapter.handleMessage({
      id: 12,
      jsonrpc: "2.0",
      method: EngineMethod.Reset,
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    adapter.dispose();
    expect(onNotification).not.toHaveBeenCalled();
  });
});
