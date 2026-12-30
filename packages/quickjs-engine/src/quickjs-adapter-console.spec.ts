/**
 * Unit tests for QuickJSEngineAdapter console output and suppression.
 */

import {
  EngineMethod,
  MAX_OUTPUT_MEMORY_BYTES,
} from "@glyphide/rpc-protocol/constants";
import { isEngineOutputBatchPayload } from "@glyphide/rpc-protocol/guards";
import {
  decodeOutputBatch,
  OutputEncoding,
  readOutputBatchRecords,
} from "@glyphide/rpc-protocol/output-batch";
import type { EngineOutputBatchPayload } from "@glyphide/rpc-protocol/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_COLLECTION_ENTRIES,
  MAX_STRING_LENGTH,
  STRING_TRUNCATION_SUFFIX,
} from "./console-ast-builder.ts";
import type {
  CapturedNotification,
  CapturedResponse,
} from "./quickjs-adapter.test-helpers.ts";
import {
  captureDecodedNotification,
  sendInitAndWait,
  sendRequest,
  TIME_LOG_REGEX,
  wireAdapter,
} from "./quickjs-adapter.test-helpers.ts";
import { QuickJSEngineAdapter } from "./quickjs-adapter.ts";
import type { ConsoleToken } from "./types.ts";

describe("QuickJSEngineAdapter — console", () => {
  let adapter: QuickJSEngineAdapter;

  beforeEach(() => {
    adapter = new QuickJSEngineAdapter();
  });

  afterEach(() => {
    adapter.dispose();
  });

  describe("console.group / groupCollapsed / groupEnd", () => {
    let notifications: CapturedNotification[];

    beforeEach(async () => {
      notifications = [];
      wireAdapter(adapter, [], notifications);
      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      notifications.length = 0;
    });

    it("console.group emits 'group' notification with label token", async () => {
      await sendRequest(adapter, {
        id: 30,
        method: EngineMethod.Run,
        params: { code: 'console.group("Outer");' },
      });

      expect(notifications).toHaveLength(1);
      expect(notifications[0].method).toBe(EngineMethod.OutputBatch);
      expect(notifications[0].params?.type).toBe("group");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "Outer" },
      ]);
    });

    it("console.group with no arguments emits empty token array", async () => {
      await sendRequest(adapter, {
        id: 31,
        method: EngineMethod.Run,
        params: { code: "console.group();" },
      });

      expect(notifications[0].params?.type).toBe("group");
      expect(notifications[0].params?.data).toEqual([]);
    });

    it("console.groupCollapsed emits 'groupCollapsed' notification", async () => {
      await sendRequest(adapter, {
        id: 32,
        method: EngineMethod.Run,
        params: { code: 'console.groupCollapsed("Collapsed");' },
      });

      expect(notifications[0].params?.type).toBe("groupCollapsed");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "Collapsed" },
      ]);
    });

    it("console.groupEnd emits 'groupEnd' notification with empty token array", async () => {
      await sendRequest(adapter, {
        id: 33,
        method: EngineMethod.Run,
        params: { code: "console.groupEnd();" },
      });

      expect(notifications[0].params?.type).toBe("groupEnd");
      expect(notifications[0].params?.data).toEqual([]);
    });

    it("group sequence emits expected notification types in order", async () => {
      await sendRequest(adapter, {
        id: 34,
        method: EngineMethod.Run,
        params: {
          code: [
            'console.group("outer");',
            'console.log("child");',
            "console.groupEnd();",
          ].join("\n"),
        },
      });

      expect(notifications).toHaveLength(3);
      expect(notifications[0].params?.type).toBe("group");
      expect(notifications[1].params?.type).toBe("log");
      expect(notifications[2].params?.type).toBe("groupEnd");
    });
  });

  describe("console extended methods (trace, time, count, assert)", () => {
    let notifications: CapturedNotification[];

    beforeEach(async () => {
      notifications = [];
      wireAdapter(adapter, [], notifications);
      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      notifications.length = 0;
    });

    it("console.assert emits 'assert' notification with formatted error message when condition is false", async () => {
      await sendRequest(adapter, {
        id: 40,
        method: EngineMethod.Run,
        params: { code: 'console.assert(false, "Expected %d", 42);' },
      });

      expect(notifications).toHaveLength(1);
      expect(notifications[0].params?.type).toBe("assert");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "Assertion failed: Expected 42" },
      ]);
    });

    it("console.assert does not emit when condition is true", async () => {
      await sendRequest(adapter, {
        id: 41,
        method: EngineMethod.Run,
        params: { code: 'console.assert(true, "Expected %d", 42);' },
      });

      expect(notifications).toHaveLength(0);
    });

    it("console.time, timeLog, timeEnd emit appropriate notifications", async () => {
      await sendRequest(adapter, {
        id: 42,
        method: EngineMethod.Run,
        params: {
          code: [
            'console.time("foo");',
            'console.timeLog("foo", "step");',
            'console.timeEnd("foo");',
          ].join("\n"),
        },
      });

      // time() doesn't emit unless it warns
      expect(notifications).toHaveLength(2);
      expect(notifications[0].params?.type).toBe("timeLog");
      const logData = notifications[0].params?.data as ConsoleToken[];
      expect(logData[0].type).toBe("string");
      expect(logData[0].value).toMatch(TIME_LOG_REGEX);
      expect(logData[1]).toEqual({ type: "string", value: "step" });

      expect(notifications[1].params?.type).toBe("timeEnd");
      const endData = notifications[1].params?.data as ConsoleToken[];
      expect(endData[0].type).toBe("string");
      expect(endData[0].value).toMatch(TIME_LOG_REGEX);
    });

    it("console.count emits incremental values", async () => {
      await sendRequest(adapter, {
        id: 43,
        method: EngineMethod.Run,
        params: {
          code: [
            "console.count();",
            'console.count("foo");',
            'console.count("foo");',
            'console.countReset("foo");',
            'console.count("foo");',
          ].join("\n"),
        },
      });

      expect(notifications).toHaveLength(4);
      expect(notifications[0].params?.type).toBe("count");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "default: 1" },
      ]);
      expect(notifications[1].params?.data).toEqual([
        { type: "string", value: "foo: 1" },
      ]);
      expect(notifications[2].params?.data).toEqual([
        { type: "string", value: "foo: 2" },
      ]);
      // countReset does not emit
      expect(notifications[3].params?.data).toEqual([
        { type: "string", value: "foo: 1" },
      ]);
    });

    it("console.trace emits groupCollapsed, trace, and groupEnd", async () => {
      await sendRequest(adapter, {
        id: 44,
        method: EngineMethod.Run,
        params: {
          code: 'function myTrace() { console.trace("here"); } myTrace();',
        },
      });

      expect(notifications).toHaveLength(3);
      expect(notifications[0].params?.type).toBe("groupCollapsed");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "here" },
      ]);

      expect(notifications[1].params?.type).toBe("trace");
      const traceData = notifications[1].params?.data as ConsoleToken[];
      expect(traceData[0].type).toBe("string");
      expect(traceData[0].value).toContain("myTrace");

      expect(notifications[2].params?.type).toBe("groupEnd");
    });
  });

  describe("console edge cases (Invalid Date, non-finite numbers, console.dir)", () => {
    let responses: CapturedResponse[];
    let notifications: CapturedNotification[];

    beforeEach(async () => {
      responses = [];
      notifications = [];
      wireAdapter(adapter, responses, notifications);
      const initResponse = await sendRequest(adapter, {
        id: "init-console-edge",
        method: EngineMethod.Init,
      });
      if (initResponse.error) {
        throw new Error(initResponse.error.message);
      }
    });

    it("emits Invalid Date token for invalid Date values instead of throwing RangeError", async () => {
      const runResponse = await sendRequest(adapter, {
        id: "run-invalid-date",
        method: EngineMethod.Run,
        params: {
          code: 'console.log(new Date("invalid"), new Date(NaN));',
        },
      });

      expect(runResponse.error).toBeUndefined();
      expect(runResponse.result).toMatchObject({ executed: true });
      expect(notifications).toHaveLength(1);
      expect(notifications[0].params?.type).toBe("log");
      expect(notifications[0].params?.data).toEqual([
        { type: "date", value: "Invalid Date" },
        { type: "date", value: "Invalid Date" },
      ]);
    });

    it("emits Invalid Date token for invalid Date nested in collections", async () => {
      const runResponse = await sendRequest(adapter, {
        id: "run-nested-invalid-date",
        method: EngineMethod.Run,
        params: {
          code: `
            const bad = new Date("not-a-date");
            console.log({ d: bad }, [bad], new Map([["d", bad]]), new Set([bad]));
          `,
        },
      });

      expect(runResponse.error).toBeUndefined();
      expect(runResponse.result).toMatchObject({ executed: true });
      expect(notifications).toHaveLength(1);
      expect(notifications[0].params?.data).toEqual([
        {
          properties: { d: { type: "date", value: "Invalid Date" } },
          type: "object",
        },
        {
          elements: [{ type: "date", value: "Invalid Date" }],
          length: 1,
          type: "array",
        },
        {
          entries: [
            [
              { type: "string", value: "d" },
              { type: "date", value: "Invalid Date" },
            ],
          ],
          size: 1,
          type: "map",
        },
        {
          elements: [{ type: "date", value: "Invalid Date" }],
          size: 1,
          type: "set",
        },
      ]);
    });

    it("continues to emit ISO timestamp strings for valid Date instances", async () => {
      const runResponse = await sendRequest(adapter, {
        id: "run-valid-date",
        method: EngineMethod.Run,
        params: {
          code: 'console.log(new Date("2020-01-01T00:00:00.000Z"), new Date(0));',
        },
      });

      expect(runResponse.error).toBeUndefined();
      expect(notifications).toHaveLength(1);
      expect(notifications[0].params?.data).toEqual([
        { type: "date", value: "2020-01-01T00:00:00.000Z" },
        { type: "date", value: "1970-01-01T00:00:00.000Z" },
      ]);
    });

    it("preserves NaN, Infinity, and -Infinity inside objects, arrays, maps, and sets in RawQuickJsJsonTokens encoding", async () => {
      const runResponse = await sendRequest(adapter, {
        id: "run-non-finite-collections",
        method: EngineMethod.Run,
        params: {
          code: `
            console.log(
              { nan: NaN, inf: Infinity, negInf: -Infinity, finite: 42 },
              [NaN, Infinity, -Infinity],
              new Map([[NaN, Infinity], ["neg", -Infinity]]),
              new Set([NaN, Infinity, -Infinity])
            );
          `,
        },
      });

      expect(runResponse.error).toBeUndefined();
      expect(notifications).toHaveLength(1);
      expect(notifications[0].encoding).toBe(
        OutputEncoding.RawQuickJsJsonTokens
      );
      expect(notifications[0].params?.data).toEqual([
        {
          properties: {
            finite: { type: "number", value: 42 },
            inf: { type: "number", value: "Infinity" },
            nan: { type: "number", value: "NaN" },
            negInf: { type: "number", value: "-Infinity" },
          },
          type: "object",
        },
        {
          elements: [
            { type: "number", value: "NaN" },
            { type: "number", value: "Infinity" },
            { type: "number", value: "-Infinity" },
          ],
          length: 3,
          type: "array",
        },
        {
          entries: [
            [
              { type: "number", value: "NaN" },
              { type: "number", value: "Infinity" },
            ],
            [
              { type: "string", value: "neg" },
              { type: "number", value: "-Infinity" },
            ],
          ],
          size: 2,
          type: "map",
        },
        {
          elements: [
            { type: "number", value: "NaN" },
            { type: "number", value: "Infinity" },
            { type: "number", value: "-Infinity" },
          ],
          size: 3,
          type: "set",
        },
      ]);
    });

    it("preserves mixed top-level non-finite numbers when serialized with an object", async () => {
      const runResponse = await sendRequest(adapter, {
        id: "run-non-finite-mixed",
        method: EngineMethod.Run,
        params: {
          code: "console.log(NaN, Infinity, -Infinity, { ok: true });",
        },
      });

      expect(runResponse.error).toBeUndefined();
      expect(notifications).toHaveLength(1);
      expect(notifications[0].encoding).toBe(
        OutputEncoding.RawQuickJsJsonTokens
      );
      expect(notifications[0].params?.data).toEqual([
        { type: "number", value: "NaN" },
        { type: "number", value: "Infinity" },
        { type: "number", value: "-Infinity" },
        {
          properties: {
            ok: { type: "boolean", value: true },
          },
          type: "object",
        },
      ]);
    });

    it("emits structured tokens from console.dir after INIT", async () => {
      const runResponse = await sendRequest(adapter, {
        id: "run-dir-object",
        method: EngineMethod.Run,
        params: {
          code: "console.dir({ a: 1, list: [2, 3] });",
        },
      });

      expect(runResponse.error).toBeUndefined();
      expect(notifications).toHaveLength(1);
      expect(notifications[0].params?.type).toBe("log");
      expect(notifications[0].params?.data).toEqual([
        {
          properties: {
            a: { type: "number", value: 1 },
            list: {
              elements: [
                { type: "number", value: 2 },
                { type: "number", value: 3 },
              ],
              length: 2,
              type: "array",
            },
          },
          type: "object",
        },
      ]);
    });

    it("console.dir emits only the first argument without format-specifier substitution", async () => {
      const runResponse = await sendRequest(adapter, {
        id: "run-dir-no-format",
        method: EngineMethod.Run,
        params: {
          code: `
            console.dir("%s %d", "hello", 42);
            console.dir({ a: 1 }, { depth: null });
            console.dir();
          `,
        },
      });

      expect(runResponse.error).toBeUndefined();
      expect(notifications).toHaveLength(3);
      expect(notifications[0].params?.type).toBe("log");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "%s %d" },
      ]);
      expect(notifications[1].params?.type).toBe("log");
      expect(notifications[1].params?.data).toEqual([
        {
          properties: { a: { type: "number", value: 1 } },
          type: "object",
        },
      ]);
      expect(notifications[2].params?.type).toBe("log");
      expect(notifications[2].params?.data).toEqual([{ type: "undefined" }]);
    });

    it("keeps console.dir available after RESET without format-specifier substitution", async () => {
      const resetResponse = await sendRequest(adapter, {
        id: "reset-dir",
        method: EngineMethod.Reset,
      });
      expect(resetResponse.error).toBeUndefined();

      const runResponse = await sendRequest(adapter, {
        id: "run-dir-after-reset",
        method: EngineMethod.Run,
        params: {
          code: 'console.dir("%s %i", "ignored", 99);',
        },
      });

      expect(runResponse.error).toBeUndefined();
      expect(notifications).toHaveLength(1);
      expect(notifications[0].params?.type).toBe("log");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "%s %i" },
      ]);
    });
  });

  describe("notification suppression", () => {
    it("does not emit response when INIT is received as a notification", async () => {
      const responses: CapturedResponse[] = [];
      adapter.setup(
        (r) => responses.push(r),
        () => undefined
      );

      adapter.handleMessage({
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      } as never);

      await Promise.resolve();
      expect(responses).toHaveLength(0);
    });

    it("does not emit response when RUN is received as a notification", async () => {
      const responses: CapturedResponse[] = [];
      adapter.setup(
        (r) => responses.push(r),
        () => undefined
      );

      adapter.handleMessage({
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "1 + 1" },
      } as never);

      await Promise.resolve();
      expect(responses).toHaveLength(0);
    });

    it("does not emit response when RESET is received as a notification", async () => {
      const responses: CapturedResponse[] = [];
      adapter.setup(
        (r) => responses.push(r),
        () => undefined
      );

      adapter.handleMessage({
        jsonrpc: "2.0",
        method: EngineMethod.Reset,
      } as never);

      await Promise.resolve();
      expect(responses).toHaveLength(0);
    });

    it("never emits a response envelope with an undefined identifier on valid request", async () => {
      const response = await sendInitAndWait(adapter, "req-qjs-1");

      expect(response.id).toBe("req-qjs-1");
      expect(response.id).not.toBeUndefined();
    });

    it("validates maxOutputMemory during INIT and echoes confirmed value without poisoning prior config", async () => {
      const validResponse = await sendInitAndWait(adapter, "init-valid", {
        maxOutputMemory: 16 * 1024 * 1024,
      });

      expect(validResponse.error).toBeUndefined();
      expect(validResponse.result).toMatchObject({
        maxOutputMemory: 16 * 1024 * 1024,
      });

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
        // biome-ignore lint/performance/noAwaitInLoops: Sequential RPC checks preserve config assertion order
        const response = await sendInitAndWait(adapter, `init-bad-${index}`, {
          maxOutputMemory: badValue as number,
        });
        expect(response.error?.message).toContain("Invalid maxOutputMemory");
      }

      // Passing undefined preserves the previous valid maxOutputMemory.
      const keepResponse = await sendInitAndWait(adapter, "init-keep", {
        maxOutputMemory: undefined,
      });
      expect(keepResponse.error).toBeUndefined();
      expect(keepResponse.result).toMatchObject({
        maxOutputMemory: 16 * 1024 * 1024,
      });

      // Exact upper bound (1 GB) is accepted.
      const maxResponse = await sendInitAndWait(adapter, "init-max", {
        maxOutputMemory: MAX_OUTPUT_MEMORY_BYTES,
      });
      expect(maxResponse.error).toBeUndefined();
      expect(maxResponse.result).toMatchObject({
        maxOutputMemory: MAX_OUTPUT_MEMORY_BYTES,
      });
    });

    it("retains 100% of a 6,000-log burst across transferable ENGINE.OUTPUT_BATCH frames", async () => {
      const rawBatches: Array<{
        method: string;
        payload: EngineOutputBatchPayload;
        transfer?: Transferable[];
      }> = [];
      const eventOrder: string[] = [];
      const pending = new Map<number | string | null, () => void>();
      const waitFor = (id: number) =>
        new Promise<void>((resolve) => {
          pending.set(id, resolve);
        });

      adapter.setup(
        (response) => {
          eventOrder.push(`response:${String(response.id)}`);
          const resolve = pending.get(response.id);
          if (resolve) {
            pending.delete(response.id);
            resolve();
          }
        },
        (method, params, transfer) => {
          if (
            method === EngineMethod.OutputBatch &&
            isEngineOutputBatchPayload(params)
          ) {
            rawBatches.push({ method, payload: params, transfer });
            eventOrder.push("batch");
          }
        }
      );

      const initDone = waitFor(1);
      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await initDone;

      eventOrder.length = 0;
      const runDone = waitFor(2);
      adapter.handleMessage({
        id: 2,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
            for (let i = 0; i < 6000; i++) {
              console.log("burst-" + i);
            }
          `,
        },
      });
      await runDone;

      expect(rawBatches.length).toBeGreaterThan(1);
      for (const batch of rawBatches) {
        expect(batch.method).toBe(EngineMethod.OutputBatch);
        expect(batch.transfer).toEqual([batch.payload.buffer]);
      }

      const decodedRecords = rawBatches.flatMap((batch) =>
        decodeOutputBatch(batch.payload)
      );
      expect(decodedRecords).toHaveLength(6000);
      expect(decodedRecords[0].data).toEqual([
        { type: "string", value: "burst-0" },
      ]);
      expect(decodedRecords[5999].data).toEqual([
        { type: "string", value: "burst-5999" },
      ]);
      expect(eventOrder.at(-1)).toBe("response:2");
    });

    it("flushes inline when buffered bytes reach 64 KB", async () => {
      const batches: EngineOutputBatchPayload[] = [];
      const events: string[] = [];
      const pending = new Map<number | string | null, () => void>();
      const waitFor = (id: number) =>
        new Promise<void>((resolve) => {
          pending.set(id, resolve);
        });

      adapter.setup(
        (response) => {
          events.push("response");
          const resolve = pending.get(response.id);
          if (resolve) {
            pending.delete(response.id);
            resolve();
          }
        },
        (method, params) => {
          if (
            method === EngineMethod.OutputBatch &&
            isEngineOutputBatchPayload(params)
          ) {
            batches.push(params);
            events.push("batch");
          }
        }
      );

      const initDone = waitFor(1);
      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await initDone;

      events.length = 0;
      const runDone = waitFor(2);
      adapter.handleMessage({
        id: 2,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
            const chunk = "x".repeat(40000);
            console.log(chunk);
            console.log(chunk);
            console.log("tail");
          `,
        },
      });
      await runDone;

      expect(batches.length).toBeGreaterThanOrEqual(2);
      expect(batches[0].byteLength).toBeGreaterThanOrEqual(64 * 1024);
      expect(events.at(-1)).toBe("response");
    });

    it("amortizes performance.now() checks after 32 emits and flushes after 16 ms", async () => {
      const perfSpy = vi.spyOn(performance, "now").mockReturnValue(100);

      const batches: EngineOutputBatchPayload[] = [];
      let resolveInit!: () => void;
      const initDone = new Promise<void>((resolve) => {
        resolveInit = resolve;
      });
      adapter.setup(
        (response) => {
          if (response.id === 1) {
            resolveInit();
          }
        },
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
        });
        await initDone;

        perfSpy.mockClear();
        adapter.handleMessage({
          id: 2,
          jsonrpc: "2.0",
          method: EngineMethod.Run,
          params: {
            code: `
              for (let i = 0; i < 256; i++) {
                console.log(i);
              }
            `,
          },
        });

        // Emits 1..32 read the clock; emits 33..256 check every 32 emits (7 reads) => 39 reads total.
        expect(perfSpy.mock.calls.length).toBeLessThanOrEqual(48);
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
              for (let i = 0; i < 70; i++) {
                console.log(i);
              }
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

    it("flushes initial logs during long synchronous compute without harming timeout bounds", async () => {
      const eventOrder: string[] = [];
      const batchTimesMs: number[] = [];
      const rawBatches: Array<{
        payload: EngineOutputBatchPayload;
        transfer?: Transferable[];
      }> = [];
      let responseTimeMs = 0;
      const initResolvers = new Map<number | string | null, () => void>();
      const waitForInit = (requestId: number) =>
        new Promise<void>((resolve) => {
          initResolvers.set(requestId, resolve);
        });

      adapter.setup(
        (response) => {
          responseTimeMs = performance.now();
          eventOrder.push(
            `response:${response.error ? "error" : "ok"}:${String(response.id)}`
          );
          const resolver = initResolvers.get(response.id);
          if (resolver) {
            initResolvers.delete(response.id);
            resolver();
          }
        },
        (method, params, transfer) => {
          if (
            method === EngineMethod.OutputBatch &&
            isEngineOutputBatchPayload(params)
          ) {
            batchTimesMs.push(performance.now());
            rawBatches.push({ payload: params, transfer });
            eventOrder.push("batch");
          }
        }
      );

      const firstInitDone = waitForInit(1);
      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await firstInitDone;

      // Sub-case 1: no post-compute log; batch must still flush mid-compute via interrupt handler.
      eventOrder.length = 0;
      batchTimesMs.length = 0;
      rawBatches.length = 0;
      responseTimeMs = 0;
      adapter.handleMessage({
        id: 2,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
            console.log("before-sync-1");
            console.log("before-sync-2");
            {
              const start = performance.now();
              let acc = 0;
              while (performance.now() - start < 80) {
                for (let k = 0; k < 2000; k += 1) {
                  acc += k;
                }
              }
            }
          `,
        },
      });

      expect(rawBatches).toHaveLength(1);
      expect(rawBatches[0].transfer).toEqual([rawBatches[0].payload.buffer]);
      expect(eventOrder).toEqual(["batch", "response:ok:2"]);
      expect(
        decodeOutputBatch(rawBatches[0].payload).map((record) => record.data)
      ).toEqual([
        [{ type: "string", value: "before-sync-1" }],
        [{ type: "string", value: "before-sync-2" }],
      ]);
      expect(responseTimeMs - batchTimesMs[0]).toBeGreaterThanOrEqual(30);

      // Sub-case 2: with a post-compute log, initial log arrives well before the trailing log.
      eventOrder.length = 0;
      batchTimesMs.length = 0;
      rawBatches.length = 0;
      adapter.handleMessage({
        id: 3,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
            console.log("before-sync");
            {
              const start = performance.now();
              let acc = 0;
              while (performance.now() - start < 80) {
                for (let k = 0; k < 2000; k += 1) {
                  acc += k;
                }
              }
            }
            console.log("after-sync");
          `,
        },
      });

      expect(rawBatches).toHaveLength(2);
      expect(
        decodeOutputBatch(rawBatches[0].payload).map((record) => record.data)
      ).toEqual([[{ type: "string", value: "before-sync" }]]);
      expect(
        decodeOutputBatch(rawBatches[1].payload).map((record) => record.data)
      ).toEqual([[{ type: "string", value: "after-sync" }]]);
      expect(batchTimesMs[1] - batchTimesMs[0]).toBeGreaterThanOrEqual(30);

      // Sub-case 3: timeout precision remains intact with a pending batch.
      eventOrder.length = 0;
      rawBatches.length = 0;
      const secondInitDone = waitForInit(4);
      adapter.handleMessage({
        id: 4,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
        params: { timeout: 50 },
      });
      await secondInitDone;

      eventOrder.length = 0;
      const timeoutStartMs = performance.now();
      adapter.handleMessage({
        id: 5,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
            console.log("before-timeout");
            while (true) {}
          `,
        },
      });
      const timeoutElapsedMs = performance.now() - timeoutStartMs;

      expect(eventOrder).toEqual(["batch", "response:error:5"]);
      expect(
        decodeOutputBatch(rawBatches[0].payload).map((record) => record.data)
      ).toEqual([[{ type: "string", value: "before-timeout" }]]);
      expect(timeoutElapsedMs).toBeLessThan(300);
    });

    it("flushes sporadic low-volume logs under 32 emits after 16 ms", async () => {
      const perfSpy = vi.spyOn(performance, "now");
      const rawBatches: Array<{
        payload: EngineOutputBatchPayload;
        transfer?: Transferable[];
      }> = [];
      let resolveInit!: () => void;
      const initDone = new Promise<void>((resolve) => {
        resolveInit = resolve;
      });

      adapter.setup(
        (response) => {
          if (response.id === 1) {
            resolveInit();
          }
        },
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
        });
        await initDone;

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
              console.log("a");
              console.log("b");
              console.log("c");
              console.log("d");
            `,
          },
        });

        expect(rawBatches.map((batch) => batch.payload.count)).toEqual([
          2, 1, 1,
        ]);
        for (const batch of rawBatches) {
          expect(batch.transfer).toEqual([batch.payload.buffer]);
        }
        expect(
          rawBatches
            .flatMap((batch) => decodeOutputBatch(batch.payload))
            .map((record) => record.data)
        ).toEqual([
          [{ type: "string", value: "a" }],
          [{ type: "string", value: "b" }],
          [{ type: "string", value: "c" }],
          [{ type: "string", value: "d" }],
        ]);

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
              for (let i = 0; i < 7; i++) {
                console.log(i);
              }
            `,
          },
        });

        expect(rawBatches.map((batch) => batch.payload.count)).toEqual([6, 1]);
      } finally {
        perfSpy.mockRestore();
      }
    });

    it("flushes buffered records strictly before sending RUN error responses", async () => {
      const eventOrder: string[] = [];
      const notifications: CapturedNotification[] = [];
      const initResolvers = new Map<number | string | null, () => void>();
      const waitForInit = (requestId: number) =>
        new Promise<void>((resolve) => {
          initResolvers.set(requestId, resolve);
        });

      adapter.setup(
        (response) => {
          eventOrder.push(
            `response:${response.error ? "error" : "ok"}:${String(response.id)}`
          );
          const resolver = initResolvers.get(response.id);
          if (resolver) {
            initResolvers.delete(response.id);
            resolver();
          }
        },
        (method, params, transfer) => {
          eventOrder.push("batch");
          captureDecodedNotification(notifications, method, params, transfer);
        }
      );

      const firstInitDone = waitForInit(1);
      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await firstInitDone;

      eventOrder.length = 0;
      const firstRunDone = waitForInit(2);
      adapter.handleMessage({
        id: 2,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
            console.log("before throw");
            throw new Error("boom");
          `,
        },
      });
      await firstRunDone;

      expect(eventOrder).toEqual(["batch", "response:error:2"]);
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "before throw" },
      ]);

      eventOrder.length = 0;
      notifications.length = 0;
      const secondInitDone = waitForInit(3);
      adapter.handleMessage({
        id: 3,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
        params: { timeout: 60 },
      });
      await secondInitDone;

      eventOrder.length = 0;
      const secondRunDone = waitForInit(4);
      adapter.handleMessage({
        id: 4,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
            console.log("before timeout");
            while (true) {}
          `,
        },
      });
      await secondRunDone;

      expect(eventOrder).toEqual(["batch", "response:error:4"]);
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "before timeout" },
      ]);
    });

    it("encodes all-primitive calls as BinaryPrimitiveTokens and collections as RawQuickJsJsonTokens with zero worker JSON.parse calls", async () => {
      const rawBatches: EngineOutputBatchPayload[] = [];
      const jsonParseSpy = vi.spyOn(JSON, "parse");
      const pending = new Map<number | string | null, () => void>();
      const waitFor = (id: number) =>
        new Promise<void>((resolve) => {
          pending.set(id, resolve);
        });

      adapter.setup(
        (response) => {
          const resolve = pending.get(response.id);
          if (resolve) {
            pending.delete(response.id);
            resolve();
          }
        },
        (method, params) => {
          if (
            method === EngineMethod.OutputBatch &&
            isEngineOutputBatchPayload(params)
          ) {
            rawBatches.push(params);
          }
        }
      );

      const initDone = waitFor(1);
      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await initDone;

      jsonParseSpy.mockClear();
      const runDone = waitFor(2);
      adapter.handleMessage({
        id: 2,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
            console.log("inner value", 40, -0, 3.5, NaN, Infinity, -Infinity, true, false, null, undefined, 123n, "");
            console.groupEnd();
            console.log({ a: 1, toString: "safe" });
          `,
        },
      });
      await runDone;

      expect(jsonParseSpy).not.toHaveBeenCalled();
      jsonParseSpy.mockRestore();

      expect(rawBatches).toHaveLength(1);
      const rawRecords = readOutputBatchRecords(rawBatches[0]);
      expect(rawRecords).toHaveLength(3);
      expect(rawRecords[0].encoding).toBe(OutputEncoding.BinaryPrimitiveTokens);
      expect(rawRecords[1].encoding).toBe(OutputEncoding.BinaryPrimitiveTokens);
      expect(rawRecords[2].encoding).toBe(OutputEncoding.RawQuickJsJsonTokens);

      const decoded = decodeOutputBatch(rawBatches[0]);
      const primitiveTokens = decoded[0].data as Array<{
        type: string;
        value?: unknown;
      }>;
      expect(primitiveTokens[0]).toEqual({
        type: "string",
        value: "inner value",
      });
      expect(primitiveTokens[1]).toEqual({ type: "number", value: 40 });
      expect(Object.is(primitiveTokens[2].value, -0)).toBe(true);
      expect(primitiveTokens[3]).toEqual({ type: "number", value: 3.5 });
      expect(Number.isNaN(primitiveTokens[4].value)).toBe(true);
      expect(primitiveTokens[5]).toEqual({
        type: "number",
        value: Number.POSITIVE_INFINITY,
      });
      expect(primitiveTokens[6]).toEqual({
        type: "number",
        value: Number.NEGATIVE_INFINITY,
      });
      expect(primitiveTokens[7]).toEqual({ type: "boolean", value: true });
      expect(primitiveTokens[8]).toEqual({ type: "boolean", value: false });
      expect(primitiveTokens[9]).toEqual({ type: "null" });
      expect(primitiveTokens[10]).toEqual({ type: "undefined" });
      expect(primitiveTokens[11]).toEqual({ type: "bigint", value: "123" });
      expect(primitiveTokens[12]).toEqual({ type: "string", value: "" });
      expect(decoded[1].type).toBe("groupEnd");
      expect(decoded[1].data).toEqual([]);
      expect(decoded[2].data).toEqual([
        {
          properties: {
            a: { type: "number", value: 1 },
            toString: { type: "string", value: "safe" },
          },
          type: "object",
        },
      ]);
    });

    it("enforces per-log depth, collection entry, string, and oversized bigint truncation caps", async () => {
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, [], notifications);
      await sendRequest(adapter, { id: 1, method: EngineMethod.Init });

      await sendRequest(adapter, {
        id: 2,
        method: EngineMethod.Run,
        params: {
          code: `
            let deep = { leaf: 1 };
            for (let i = 0; i < 100; i++) {
              deep = { next: deep };
            }
            console.log(deep);

            const bigArr = [];
            for (let i = 0; i < 1050; i++) bigArr.push(i);
            console.log(bigArr);

            const bigObj = {};
            for (let i = 0; i < 1020; i++) bigObj["k" + i] = i;
            console.log(bigObj);

            const bigMap = new Map();
            for (let i = 0; i < 1010; i++) bigMap.set(i, i);
            console.log(bigMap);

            const bigSet = new Set();
            for (let i = 0; i < 1015; i++) bigSet.add(i);
            console.log(bigSet);

            const longStr = "a".repeat(70000);
            console.log(longStr);
            console.log({ text: longStr });
            console.log(10n ** 70000n);
          `,
        },
      });

      expect(notifications).toHaveLength(8);

      const getFirstToken = <T>(index: number): T => {
        const tokens = notifications[index].params?.data;
        if (!Array.isArray(tokens) || tokens.length === 0) {
          throw new Error(`Expected non-empty token list at index ${index}`);
        }
        return tokens[0] as T;
      };

      // Depth cap (8) stops before stack overflow.
      let cursor = getFirstToken<{
        properties?: Record<string, unknown>;
        type: string;
        value?: string;
      }>(0);
      let depthReached = 0;
      while (cursor.type === "object" && cursor.properties?.next) {
        depthReached += 1;
        cursor = cursor.properties.next as typeof cursor;
      }
      expect(depthReached).toBe(8);
      expect(cursor).toEqual({
        type: "string",
        value: "[Truncated: max depth]",
      });

      // Array cap (1,000 items + summary marker).
      const arrayToken = getFirstToken<{
        elements: ConsoleToken[];
        length: number;
        type: "array";
      }>(1);
      expect(arrayToken.length).toBe(1050);
      expect(arrayToken.elements).toHaveLength(MAX_COLLECTION_ENTRIES + 1);
      expect(arrayToken.elements.at(-1)).toEqual({
        type: "string",
        value: "[Truncated: 50 more items]",
      });

      // Object cap (1,000 properties + [Truncated] marker).
      const objectToken = getFirstToken<{
        properties: Record<string, ConsoleToken>;
        type: "object";
      }>(2);
      expect(Object.keys(objectToken.properties)).toHaveLength(
        MAX_COLLECTION_ENTRIES + 1
      );
      expect(objectToken.properties["[Truncated]"]).toEqual({
        type: "string",
        value: "[Truncated: 20 more properties]",
      });

      // Map cap (1,000 entries + summary marker).
      const mapToken = getFirstToken<{
        entries: [ConsoleToken, ConsoleToken][];
        size: number;
        type: "map";
      }>(3);
      expect(mapToken.size).toBe(1010);
      expect(mapToken.entries).toHaveLength(MAX_COLLECTION_ENTRIES + 1);
      expect(mapToken.entries.at(-1)).toEqual([
        { type: "string", value: "[Truncated]" },
        { type: "string", value: "[Truncated: 10 more entries]" },
      ]);

      // Set cap (1,000 items + summary marker).
      const setToken = getFirstToken<{
        elements: ConsoleToken[];
        size: number;
        type: "set";
      }>(4);
      expect(setToken.size).toBe(1015);
      expect(setToken.elements).toHaveLength(MAX_COLLECTION_ENTRIES + 1);
      expect(setToken.elements.at(-1)).toEqual({
        type: "string",
        value: "[Truncated: 15 more items]",
      });

      // Primitive fast-path string cap.
      const primString = getFirstToken<{ type: "string"; value: string }>(5);
      expect(primString.type).toBe("string");
      expect(primString.value).toHaveLength(
        MAX_STRING_LENGTH + STRING_TRUNCATION_SUFFIX.length
      );
      expect(primString.value.endsWith(STRING_TRUNCATION_SUFFIX)).toBe(true);

      // Nested object string cap.
      const nestedString = getFirstToken<{
        properties: { text: { type: "string"; value: string } };
      }>(6);
      expect(nestedString.properties.text.value).toHaveLength(
        MAX_STRING_LENGTH + STRING_TRUNCATION_SUFFIX.length
      );
      expect(
        nestedString.properties.text.value.endsWith(STRING_TRUNCATION_SUFFIX)
      ).toBe(true);

      // Oversized BigInt falls back to truncated string token without crashing decoder.
      const bigIntToken = getFirstToken<{ type: "string"; value: string }>(7);
      expect(bigIntToken.type).toBe("string");
      expect(bigIntToken.value).toHaveLength(
        MAX_STRING_LENGTH + STRING_TRUNCATION_SUFFIX.length
      );
      expect(bigIntToken.value.endsWith(STRING_TRUNCATION_SUFFIX)).toBe(true);
    });

    it("does not leak internal emit bindings to guest code", async () => {
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, [], notifications);
      await sendRequest(adapter, { id: 1, method: EngineMethod.Init });

      await sendRequest(adapter, {
        id: 2,
        method: EngineMethod.Run,
        params: {
          code: "console.log(typeof globalThis.__glyphide_emit_primitives__, typeof globalThis.__glyphide_emit_json__);",
        },
      });

      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "undefined" },
        { type: "string", value: "undefined" },
      ]);
    });

    it("does not split surrogate pairs when truncating long strings and emits no extra batch on reset or dispose", async () => {
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, [], notifications);
      await sendRequest(adapter, { id: 1, method: EngineMethod.Init });

      await sendRequest(adapter, {
        id: 2,
        method: EngineMethod.Run,
        params: {
          code: `console.log("a".repeat(${MAX_STRING_LENGTH - 1}) + "\\u{1F600}tail");`,
        },
      });

      const tokens = notifications[0].params?.data;
      if (!Array.isArray(tokens) || tokens.length === 0) {
        throw new Error("Expected truncated string token");
      }
      const [truncated] = tokens as { type: "string"; value: string }[];
      expect(truncated.value).toHaveLength(
        MAX_STRING_LENGTH - 1 + STRING_TRUNCATION_SUFFIX.length
      );
      expect(truncated.value.endsWith(STRING_TRUNCATION_SUFFIX)).toBe(true);

      notifications.length = 0;
      await sendRequest(adapter, { id: 3, method: EngineMethod.Reset });
      adapter.dispose();

      expect(notifications).toHaveLength(0);
    });
  });
});
