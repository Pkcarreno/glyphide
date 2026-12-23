/**
 * Unit tests for QuickJSEngineAdapter.
 */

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
import type { EngineOutputBatchPayload } from "@glyphide/rpc-protocol/types";
import type {
  EmscriptenModuleLoader,
  QuickJSEmscriptenModule,
} from "quickjs-emscripten-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_COLLECTION_ENTRIES,
  MAX_STRING_LENGTH,
  STRING_TRUNCATION_SUFFIX,
} from "./console-ast-builder.ts";
import {
  preloadQuickJSModule,
  QuickJSEngineAdapter,
} from "./quickjs-adapter.ts";
import type { ConsoleToken } from "./types.ts";
import {
  DEFAULT_MAX_FETCH_RESPONSE_BYTES,
  DEFAULT_MAX_TIMERS,
  MAX_MAX_FETCH_RESPONSE_BYTES,
  MAX_MAX_TIMERS,
  MIN_MAX_FETCH_RESPONSE_BYTES,
} from "./types.ts";

const INTERRUPTED_REGEX = /interrupted/iu;
const CANCELED_BY_RESET_REGEX = /reset/iu;

interface CapturedResponse {
  error?: { code: number; message: string };
  id: string | number | null;
  result?: unknown;
}

interface CapturedNotification {
  encoding?: OutputEncoding;
  method: string;
  params?: { type?: string; data?: unknown };
  transfer?: Transferable[];
}

function captureDecodedNotification(
  notifications: CapturedNotification[],
  method: string,
  params?: object,
  transfer?: Transferable[]
): void {
  if (
    method === EngineMethod.OutputBatch &&
    isEngineOutputBatchPayload(params)
  ) {
    const decoded = decodeOutputBatch(params);
    for (const record of decoded) {
      notifications.push({
        encoding: record.encoding,
        method,
        params: { data: record.data, type: record.type },
        transfer,
      });
    }
    return;
  }
  notifications.push({
    method,
    params: params as CapturedNotification["params"],
    transfer,
  });
}

function sendInitAndWait(
  target: Pick<QuickJSEngineAdapter, "handleMessage" | "setup">,
  requestId: number | string = "init",
  params?: Record<string, unknown>
): Promise<CapturedResponse> {
  return new Promise<CapturedResponse>((resolveResponse) => {
    target.setup(
      (response) => {
        if (response.id === requestId) {
          resolveResponse({
            error: response.error,
            id: response.id,
            result: response.result,
          });
        }
      },
      () => {
        /* noop */
      }
    );
    target.handleMessage({
      id: requestId,
      jsonrpc: "2.0",
      method: EngineMethod.Init,
      ...(params ? { params } : {}),
    });
  });
}

const TIME_LOG_REGEX = /^foo: \d+ ms$/u;

interface AdapterHarness {
  onNotification: (
    method: string,
    params?: object,
    transfer?: Transferable[]
  ) => void;
  onResponse: (response: CapturedResponse) => void;
  pending: Map<number | string | null, (response: CapturedResponse) => void>;
}

const adapterHarnesses = new WeakMap<QuickJSEngineAdapter, AdapterHarness>();

function wireAdapter(
  target: QuickJSEngineAdapter,
  responses: CapturedResponse[],
  notifications: CapturedNotification[],
  eventOrder?: string[]
): void {
  const harness: AdapterHarness = {
    onNotification: (method, params, transfer) => {
      eventOrder?.push("batch");
      captureDecodedNotification(notifications, method, params, transfer);
    },
    onResponse: (response) => {
      responses.push(response);
      eventOrder?.push(
        `response:${response.error ? "error" : "ok"}:${String(response.id)}`
      );
      const resolver = harness.pending.get(response.id);
      if (resolver) {
        harness.pending.delete(response.id);
        resolver(response);
      }
    },
    pending: new Map(),
  };
  adapterHarnesses.set(target, harness);
  target.setup(
    (response) =>
      harness.onResponse({
        error: response.error,
        id: response.id,
        result: response.result,
      }),
    harness.onNotification
  );
}

function sendRequest(
  target: QuickJSEngineAdapter,
  request: {
    id: number | string;
    method: EngineMethod;
    params?: object;
  }
): Promise<CapturedResponse> {
  const harness = adapterHarnesses.get(target);
  if (!harness) {
    throw new Error("Adapter harness not wired");
  }
  return new Promise<CapturedResponse>((resolveResponse) => {
    harness.pending.set(request.id, resolveResponse);
    target.handleMessage({
      id: request.id,
      jsonrpc: "2.0",
      method: request.method,
      ...(request.params ? { params: request.params } : {}),
    } as never);
  });
}

describe("QuickJSEngineAdapter", () => {
  let adapter: QuickJSEngineAdapter;

  beforeEach(() => {
    adapter = new QuickJSEngineAdapter();
  });

  afterEach(() => {
    adapter.dispose();
  });

  describe("init", () => {
    it("initializes QuickJS and returns capabilities", async () => {
      const response = await sendInitAndWait(adapter, 1);

      expect(response.id).toBe(1);
      expect(response.error).toBeUndefined();
      expect(response.result).toMatchObject({
        id: "quickjs",
        isInterruptible: true,
        isStateful: true,
        outputTypes: [
          "log",
          "warn",
          "error",
          "info",
          "debug",
          "table",
          "group",
          "groupCollapsed",
          "groupEnd",
          "timeLog",
          "timeEnd",
          "count",
          "assert",
          "trace",
        ],
        maxFetchResponseBytes: DEFAULT_MAX_FETCH_RESPONSE_BYTES,
        maxOutputMemory: DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
        maxTimers: DEFAULT_MAX_TIMERS,
        supportedLanguages: ["javascript"],
        timeout: 30_000,
      });
    });

    it("initializes cleanly after preloadQuickJSModule warms the WASM module", async () => {
      preloadQuickJSModule();

      const response = await sendInitAndWait(adapter, "preload-init");

      expect(response.id).toBe("preload-init");
      expect(response.error).toBeUndefined();
      expect(response.result).toMatchObject({ id: "quickjs" });
    });
  });

  describe("run", () => {
    beforeEach(async () => {
      await sendInitAndWait(adapter);
    });

    it("executes code and returns result", async () => {
      const responses: CapturedResponse[] = [];

      adapter.setup(
        (r) => responses.push({ id: r.id, result: r.result as object }),
        () => {
          /* noop */
        }
      );

      adapter.handleMessage({
        id: 4,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "1 + 1" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(responses).toHaveLength(1);
      expect(responses[0].id).toBe(4);
      expect(responses[0].result).toEqual({ executed: true, value: 2 });
    });

    it("emits log notification with structured tokens", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 5,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "console.log('hello', 'world');" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications).toHaveLength(1);
      expect(notifications[0].method).toBe(EngineMethod.OutputBatch);
      expect(notifications[0].params?.type).toBe("log");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "hello" },
        { type: "string", value: "world" },
      ]);
    });

    it("tokenizes primitives correctly", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 5,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "console.log(42, true, null, undefined);" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications[0].params?.data).toEqual([
        { type: "number", value: 42 },
        { type: "boolean", value: true },
        { type: "null" },
        { type: "undefined" },
      ]);
    });

    it("tokenizes objects and arrays", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 5,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "console.log({ a: 1 }, [1, 'two']);" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications[0].params?.data).toEqual([
        {
          properties: {
            a: { type: "number", value: 1 },
          },
          type: "object",
        },
        {
          elements: [
            { type: "number", value: 1 },
            { type: "string", value: "two" },
          ],
          length: 2,
          type: "array",
        },
      ]);
    });

    it("tokenizes complex native objects (Map, Set, Error, RegExp, Date, BigInt, Promise)", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 5,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
            console.log(
              new Map([["k", "v"]]),
              new Set([1]),
              new Error("test error"),
              /abc/g,
              new Date("2020-01-01T00:00:00.000Z"),
              123n,
              new Promise(() => {})
            );
          `,
        },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications).toHaveLength(1);
      const tokens = notifications[0].params?.data as ConsoleToken[];
      expect(tokens[0]).toEqual({
        entries: [
          [
            { type: "string", value: "k" },
            { type: "string", value: "v" },
          ],
        ],
        size: 1,
        type: "map",
      });
      expect(tokens[1]).toEqual({
        elements: [{ type: "number", value: 1 }],
        size: 1,
        type: "set",
      });
      expect(tokens[2].type).toBe("error");
      expect(tokens[2].name).toBe("Error");
      expect(tokens[2].message).toBe("test error");
      expect(typeof tokens[2].stack).toBe("string");
      expect(tokens[3]).toEqual({ flags: "g", source: "abc", type: "regexp" });
      expect(tokens[4]).toEqual({
        type: "date",
        value: "2020-01-01T00:00:00.000Z",
      });
      expect(tokens[5]).toEqual({ type: "bigint", value: "123" });
      expect(tokens[6]).toEqual({ type: "promise" });
    });

    it("handles circular references without crashing", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 5,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "const a = {}; a.self = a; console.log(a);" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications).toHaveLength(1);
      const tokens = notifications[0].params?.data as Array<{
        type: string;
        properties?: Record<string, { type: string }>;
      }>;
      expect(tokens[0].type).toBe("object");
      expect(tokens[0].properties?.self).toEqual({ type: "circular" });
    });

    it("tokenizes functions with name", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 5,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: "function myFn() {}; console.log(myFn);",
        },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications[0].params?.data).toEqual([
        { name: "myFn", source: "function myFn() {}", type: "function" },
      ]);
    });

    it("applies WHATWG format specifiers", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 5,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: 'console.log("Hello %s, you are %d", "World", 42);',
        },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "Hello World, you are 42" },
      ]);
    });

    it("preserves console method type for error", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 5,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "console.error('oops');" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications[0].params?.type).toBe("error");
    });

    it("returns error on syntax error", async () => {
      const responses: CapturedResponse[] = [];

      adapter.setup(
        (r) =>
          responses.push({
            error: r.error,
            id: r.id,
            result: r.result as object,
          }),
        () => {
          /* noop */
        }
      );

      adapter.handleMessage({
        id: 6,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "invalid code {" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(responses).toHaveLength(1);
      expect(responses[0].id).toBe(6);
      expect(responses[0].error).toBeDefined();
      expect(responses[0].error?.message).toContain("SyntaxError");
    });

    it("awaits fetch before completing RUN and updates guest state", async () => {
      // Mock global fetch for this test
      const originalFetch = globalThis.fetch;
      globalThis.fetch = async () =>
        ({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ success: true }),
        }) as Response;

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      try {
        const response = await sendRequest(adapter, {
          id: 7,
          method: EngineMethod.Run,
          params: {
            code: `
              let result = null;
              fetch("http://test.com")
                .then(r => r.json())
                .then(data => { result = data.success; console.log(result); });
              result;
            `,
          },
        });

        // Synchronous return value is still captured while RUN awaits fetch completion.
        expect(response.error).toBeUndefined();
        expect(response.result).toEqual({ executed: true, value: null });
        expect(notifications[0]?.params?.data).toEqual([
          { type: "boolean", value: true },
        ]);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
    it("emits debug notification with structured tokens", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 8,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "console.debug('debug message');" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications).toHaveLength(1);
      expect(notifications[0].method).toBe(EngineMethod.OutputBatch);
      expect(notifications[0].params?.type).toBe("debug");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "debug message" },
      ]);
    });

    it("emits table notification with structured tokens", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 9,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "console.table([{a: 1}]);" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications).toHaveLength(1);
      expect(notifications[0].method).toBe(EngineMethod.OutputBatch);
      expect(notifications[0].params?.type).toBe("table");
      expect(notifications[0].params?.data).toEqual([
        {
          elements: [
            {
              properties: {
                a: { type: "number", value: 1 },
              },
              type: "object",
            },
          ],
          length: 1,
          type: "array",
        },
      ]);
    });

    it("gracefully interrupts execution if timeout is exceeded", async () => {
      await sendInitAndWait(adapter, "init-short", { timeout: 100 });

      const capturedResponses: CapturedResponse[] = [];

      adapter.setup(
        (r) =>
          capturedResponses.push({
            error: r.error,
            id: r.id,
            result: r.result as object,
          }),
        () => {
          /* noop */
        }
      );

      adapter.handleMessage({
        id: 99,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "while(true) {}" },
      });

      // The runtime's setInterruptHandler will throw an InternalError inside the WASM environment
      // which we intercept and pass back via the RPC protocol
      await new Promise((r) => setTimeout(r, 150));

      expect(capturedResponses).toHaveLength(1);
      expect(capturedResponses[0].id).toBe(99);
      expect(capturedResponses[0].error).toBeDefined();
      expect(capturedResponses[0].error?.message).toMatch(INTERRUPTED_REGEX);
    });
  });

  describe("timers, microtasks, await-until-idle, and async errors", () => {
    it("validates maxTimers during INIT and echoes confirmed value without poisoning prior config", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      const defaultInit = await sendRequest(adapter, {
        id: "init-default",
        method: EngineMethod.Init,
      });
      expect(defaultInit.result).toMatchObject({
        maxTimers: DEFAULT_MAX_TIMERS,
      });

      const validInit = await sendRequest(adapter, {
        id: "init-valid",
        method: EngineMethod.Init,
        params: { maxTimers: 256 },
      });
      expect(validInit.error).toBeUndefined();
      expect(validInit.result).toMatchObject({ maxTimers: 256 });

      const invalidValues: unknown[] = [
        0,
        -1,
        1.5,
        MAX_MAX_TIMERS + 1,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        "100",
        null,
      ];

      for (const [index, badValue] of invalidValues.entries()) {
        // biome-ignore lint/performance/noAwaitInLoops: Sequential RPC checks preserve config assertion order
        const response = await sendRequest(adapter, {
          id: `init-bad-${index}`,
          method: EngineMethod.Init,
          params: { maxTimers: badValue as number },
        });
        expect(response.error?.message).toContain("Invalid maxTimers");
      }

      const keepInit = await sendRequest(adapter, {
        id: "init-keep",
        method: EngineMethod.Init,
        params: { maxTimers: undefined },
      });
      expect(keepInit.error).toBeUndefined();
      expect(keepInit.result).toMatchObject({ maxTimers: 256 });

      const minInit = await sendRequest(adapter, {
        id: "init-min",
        method: EngineMethod.Init,
        params: { maxTimers: 1 },
      });
      expect(minInit.result).toMatchObject({ maxTimers: 1 });

      const maxInit = await sendRequest(adapter, {
        id: "init-max",
        method: EngineMethod.Init,
        params: { maxTimers: MAX_MAX_TIMERS },
      });
      expect(maxInit.result).toMatchObject({ maxTimers: MAX_MAX_TIMERS });
    });

    it("exposes timers and queueMicrotask after INIT and Reset without leaking internal bridges", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });

      await sendRequest(adapter, {
        id: "check-init",
        method: EngineMethod.Run,
        params: {
          code: `
            const leaked = Object.getOwnPropertyNames(globalThis).filter(k => k.startsWith("__glyphide_"));
            console.log(
              typeof setTimeout,
              typeof clearTimeout,
              typeof setInterval,
              typeof clearInterval,
              typeof queueMicrotask,
              leaked.length
            );
          `,
        },
      });

      await sendRequest(adapter, { id: "reset", method: EngineMethod.Reset });

      await sendRequest(adapter, {
        id: "check-reset",
        method: EngineMethod.Run,
        params: {
          code: `
            const leaked = Object.getOwnPropertyNames(globalThis).filter(k => k.startsWith("__glyphide_"));
            const id1 = setTimeout(() => {}, 100);
            const id2 = setInterval(() => {}, 100);
            clearTimeout(id2);
            clearInterval(id1);
            console.log(
              typeof setTimeout,
              typeof clearTimeout,
              typeof setInterval,
              typeof clearInterval,
              typeof queueMicrotask,
              id1,
              id2,
              leaked.length
            );
          `,
        },
      });

      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "number", value: 0 },
      ]);
      expect(notifications[1].params?.data).toEqual([
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "number", value: 1 },
        { type: "number", value: 2 },
        { type: "number", value: 0 },
      ]);
    });

    it("forwards extra args, normalizes delays, and orders queueMicrotask with promises before timers", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });

      const runResponse = await sendRequest(adapter, {
        id: "run-order",
        method: EngineMethod.Run,
        params: {
          code: `
            console.log("sync");
            setTimeout((a, b) => console.log("timeout-neg", a, b), -50, "x", 7);
            setTimeout((v) => console.log("timeout-nan", v), NaN, "ok");
            queueMicrotask(() => console.log("microtask-1"));
            Promise.resolve().then(() => console.log("promise-1"));
            queueMicrotask(() => console.log("microtask-2"));
            let count = 0;
            const iv = setInterval((tag) => {
              count += 1;
              console.log("interval", tag, count);
              if (count === 2) clearInterval(iv);
            }, Number.POSITIVE_INFINITY, "tick");
          `,
        },
      });

      expect(runResponse.error).toBeUndefined();
      const logMessages = notifications
        .filter((notification) => notification.params?.type === "log")
        .map((notification) => {
          const data = notification.params?.data;
          if (!Array.isArray(data)) {
            return [];
          }
          return (data as ConsoleToken[]).map((token) =>
            "value" in token ? token.value : token.type
          );
        });
      expect(logMessages.slice(0, 4)).toEqual([
        ["sync"],
        ["microtask-1"],
        ["promise-1"],
        ["microtask-2"],
      ]);
      expect(logMessages).toContainEqual(["timeout-neg", "x", 7]);
      expect(logMessages).toContainEqual(["timeout-nan", "ok"]);
      expect(logMessages).toContainEqual(["interval", "tick", 1]);
      expect(logMessages).toContainEqual(["interval", "tick", 2]);
    });

    it("clamps setInterval and nested setTimeout chains deeper than 5 levels to at least 4 ms", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });

      vi.useFakeTimers();
      const scheduledTimeoutDelays: number[] = [];
      const scheduledIntervalDelays: number[] = [];
      const realSetTimeout = globalThis.setTimeout;
      const realSetInterval = globalThis.setInterval;
      const setTimeoutSpy = vi
        .spyOn(globalThis, "setTimeout")
        .mockImplementation(((
          fn: TimerHandler,
          delay?: number,
          ...args: unknown[]
        ) => {
          if (typeof delay === "number" && delay < 1000) {
            scheduledTimeoutDelays.push(delay);
          }
          return realSetTimeout(fn, delay, ...(args as []));
        }) as typeof globalThis.setTimeout);
      const setIntervalSpy = vi
        .spyOn(globalThis, "setInterval")
        .mockImplementation(((
          fn: TimerHandler,
          delay?: number,
          ...args: unknown[]
        ) => {
          scheduledIntervalDelays.push(delay ?? 0);
          return realSetInterval(fn, delay, ...(args as []));
        }) as typeof globalThis.setInterval);
      try {
        adapter.handleMessage({
          id: "run-clamp",
          jsonrpc: "2.0",
          method: EngineMethod.Run,
          params: {
            code: `
              let depth = 0;
              function step() {
                depth += 1;
                console.log("depth", depth);
                if (depth < 6) {
                  setTimeout(step, 0);
                }
              }
              setTimeout(step, 0);

              let ticks = 0;
              const iv = setInterval(() => {
                ticks += 1;
                console.log("iv", ticks);
                if (ticks >= 1) clearInterval(iv);
              }, 0);
            `,
          },
        });

        await vi.advanceTimersByTimeAsync(0);
        expect(
          notifications.some((notification) =>
            JSON.stringify(notification.params?.data).includes('"iv"')
          )
        ).toBe(false);

        await vi.advanceTimersByTimeAsync(3);
        expect(
          notifications.some((notification) =>
            JSON.stringify(notification.params?.data).includes('"iv"')
          )
        ).toBe(false);

        await vi.advanceTimersByTimeAsync(1);
        expect(
          notifications.some((notification) =>
            JSON.stringify(notification.params?.data).includes('"iv"')
          )
        ).toBe(true);

        await vi.advanceTimersByTimeAsync(10);
        expect(scheduledTimeoutDelays).toEqual([0, 0, 0, 0, 0, 4]);
        expect(scheduledIntervalDelays).toEqual([4]);
        expect(
          responses.find((response) => response.id === "run-clamp")?.result
        ).toEqual({
          executed: true,
          value: 1,
        });
      } finally {
        setTimeoutSpy.mockRestore();
        setIntervalSpy.mockRestore();
        vi.useRealTimers();
      }
    });

    it("rejects string and non-function callbacks with TypeError and enforces maxTimers with RangeError", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, {
        id: "init-limit",
        method: EngineMethod.Init,
        params: { maxTimers: 2 },
      });

      const runResponse = await sendRequest(adapter, {
        id: "run-guards",
        method: EngineMethod.Run,
        params: {
          code: `
            const results = [];
            for (const fn of [
              () => setTimeout("console.log('pwned')", 0),
              () => setInterval("1 + 1", 0),
              () => setTimeout(123, 0),
              () => queueMicrotask("bad"),
            ]) {
              try {
                fn();
                results.push("allowed");
              } catch (err) {
                results.push(err instanceof TypeError ? "TypeError" : String(err));
              }
            }

            const t1 = setTimeout(() => {}, 5000);
            const t2 = setTimeout(() => {}, 5000);
            let limitErr = "none";
            try {
              setTimeout(() => {}, 5000);
            } catch (err) {
              limitErr = err instanceof RangeError ? "RangeError" : String(err);
            }
            clearTimeout(t1);
            clearTimeout(t2);

            let reschedOk = false;
            setTimeout(() => {
              setTimeout(() => {
                setTimeout(() => { reschedOk = true; console.log("resched", reschedOk); }, 0);
              }, 0);
            }, 0);
            console.log(results.join(","), limitErr);
          `,
        },
      });

      expect(runResponse.error).toBeUndefined();
      expect(notifications[0].params?.data).toEqual([
        {
          type: "string",
          value: "TypeError,TypeError,TypeError,TypeError",
        },
        { type: "string", value: "RangeError" },
      ]);
      expect(notifications[1].params?.data).toEqual([
        { type: "string", value: "resched" },
        { type: "boolean", value: true },
      ]);
    });

    it("awaits nested timers and self-clearing intervals before sending RUN response, and resolves inert promises immediately", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      const eventOrder: string[] = [];
      wireAdapter(adapter, responses, notifications, eventOrder);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      eventOrder.length = 0;

      const timerRun = await sendRequest(adapter, {
        id: "run-idle",
        method: EngineMethod.Run,
        params: {
          code: `
            queueMicrotask(() => {
              setTimeout(() => {
                console.log("from-microtask-timer");
              }, 15);
            });
            "sync-return";
          `,
        },
      });

      expect(timerRun.result).toEqual({ executed: true, value: "sync-return" });
      expect(eventOrder).toEqual(["batch", "response:ok:run-idle"]);
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "from-microtask-timer" },
      ]);

      const startMs = Date.now();
      const clearedRun = await sendRequest(adapter, {
        id: "run-cleared",
        method: EngineMethod.Run,
        params: {
          code: `
            const id = setTimeout(() => console.log("never"), 5000);
            clearTimeout(id);
            new Promise(() => {});
          `,
        },
      });
      expect(clearedRun.result).toEqual({ executed: true, value: undefined });
      expect(Date.now() - startMs).toBeLessThan(1000);
      expect(notifications).toHaveLength(1);
    });

    it("fails immediately on synchronous top-level throw and cancels timers scheduled earlier", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      const eventOrder: string[] = [];
      wireAdapter(adapter, responses, notifications, eventOrder);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      eventOrder.length = 0;

      const runResponse = await sendRequest(adapter, {
        id: "run-throw",
        method: EngineMethod.Run,
        params: {
          code: `
            console.log("before-throw");
            setTimeout(() => console.log("should-not-fire"), 10);
            setInterval(() => console.log("interval-should-not-fire"), 10);
            throw new Error("sync boom");
          `,
        },
      });

      expect(runResponse.error?.message).toBe("Error: sync boom");
      expect(eventOrder).toEqual(["batch", "response:error:run-throw"]);

      await new Promise((r) => setTimeout(r, 80));
      expect(notifications).toHaveLength(1);
    });

    it("enforces one unified wall-clock deadline across wait time and async callbacks while keeping runtime healthy", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, {
        id: "init-timeout",
        method: EngineMethod.Init,
        params: { timeout: 100 },
      });

      const intervalTimeout = await sendRequest(adapter, {
        id: "run-interval-timeout",
        method: EngineMethod.Run,
        params: {
          code: `
            let count = 0;
            setInterval(() => {
              count += 1;
              console.log("tick", count);
            }, 20);
          `,
        },
      });
      expect(intervalTimeout.error?.message).toMatch(INTERRUPTED_REGEX);
      const ticksAtTimeout = notifications.length;
      expect(ticksAtTimeout).toBeGreaterThanOrEqual(1);

      await new Promise((r) => setTimeout(r, 80));
      expect(notifications).toHaveLength(ticksAtTimeout);

      const callbackLoopTimeout = await sendRequest(adapter, {
        id: "run-callback-loop",
        method: EngineMethod.Run,
        params: {
          code: `
            setTimeout(() => {
              while (true) {}
            }, 15);
          `,
        },
      });
      expect(callbackLoopTimeout.error?.message).toMatch(INTERRUPTED_REGEX);

      const recovery = await sendRequest(adapter, {
        id: "run-recover",
        method: EngineMethod.Run,
        params: { code: "1 + 1" },
      });
      expect(recovery.error).toBeUndefined();
      expect(recovery.result).toEqual({ executed: true, value: 2 });
    });

    it("emits uncaught timer errors, queueMicrotask throws, and unhandled rejections without stopping unrelated timers", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });

      const runResponse = await sendRequest(adapter, {
        id: "run-async-errors",
        method: EngineMethod.Run,
        params: {
          code: `
            class MyPromise extends Promise {}
            new MyPromise((_, reject) => reject("subclass-err"));
            Promise.reject(new Error("direct-reject"));
            Promise.resolve().then(() => { throw new Error("chain-throw"); });
            Promise.all([Promise.reject("all-err")]);
            Promise.reject("handled-catch").catch(() => {});
            Promise.reject("handled-finally").finally(() => {}).catch(() => {});
            (async () => {
              try {
                await Promise.reject(new Error("handled-await"));
              } catch (_e) {}
            })();
            queueMicrotask(() => { throw new Error("microtask-throw"); });
            setTimeout(() => { throw new Error("timer-throw"); }, 10);
            setTimeout(async () => { throw new Error("async-timer-throw"); }, 15);
            setTimeout(() => console.log("survivor-ok"), 30);
          `,
        },
      });

      expect(runResponse.error).toBeUndefined();

      const topAsyncResponse = await sendRequest(adapter, {
        id: "run-top-async",
        method: EngineMethod.Run,
        params: {
          code: '(async () => { throw new Error("top-async-throw"); })()',
        },
      });
      expect(topAsyncResponse.error).toBeUndefined();

      const delayedAsyncResponse = await sendRequest(adapter, {
        id: "run-delayed-async",
        method: EngineMethod.Run,
        params: {
          code: '(async () => { await new Promise((r) => setTimeout(r, 15)); throw new Error("delayed-async-throw"); })()',
        },
      });
      expect(delayedAsyncResponse.error).toBeUndefined();

      const errorText = notifications
        .filter((notification) => notification.params?.type === "error")
        .map((notification) => JSON.stringify(notification.params?.data))
        .join("\n");

      expect(errorText).toContain("subclass-err");
      expect(errorText).toContain("direct-reject");
      expect(errorText).toContain("chain-throw");
      expect(errorText).toContain("all-err");
      expect(errorText).toContain("top-async-throw");
      expect(errorText).toContain("delayed-async-throw");
      expect(errorText).toContain("microtask-throw");
      expect(errorText).toContain("timer-throw");
      expect(errorText).toContain("async-timer-throw");
      expect(errorText).not.toContain("handled-catch");
      expect(errorText).not.toContain("handled-finally");
      expect(errorText).not.toContain("handled-await");

      const survivor = notifications.find(
        (notification) =>
          notification.params?.type === "log" &&
          JSON.stringify(notification.params.data).includes("survivor-ok")
      );
      expect(survivor).toBeDefined();
    });

    it("rejects awaiting RUN on Reset and disposes active timers cleanly on Reset and dispose", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });

      const pendingRun = sendRequest(adapter, {
        id: "run-reset-midflight",
        method: EngineMethod.Run,
        params: {
          code: `
            setTimeout(() => console.log("stale-after-reset"), 60);
            setInterval(() => console.log("stale-interval"), 40);
          `,
        },
      });

      await new Promise((r) => setTimeout(r, 15));
      const resetResponse = await sendRequest(adapter, {
        id: "reset-now",
        method: EngineMethod.Reset,
      });
      const runResponse = await pendingRun;

      expect(resetResponse.result).toEqual({ reset: true });
      expect(runResponse.error?.message).toMatch(CANCELED_BY_RESET_REGEX);

      await new Promise((r) => setTimeout(r, 100));
      expect(notifications).toHaveLength(0);

      // Start fresh timers and dispose while they are still pending.
      adapter.handleMessage({
        id: "run-before-dispose",
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
            setTimeout((a) => console.log("leaked-timeout", a), 50, 1);
            setInterval((b) => console.log("leaked-interval", b), 50, 2);
          `,
        },
      });
      await new Promise((r) => setTimeout(r, 10));
      expect(() => adapter.dispose()).not.toThrow();

      await new Promise((r) => setTimeout(r, 100));
      expect(notifications).toHaveLength(0);
    });
  });

  describe("reset", () => {
    beforeEach(async () => {
      await sendInitAndWait(adapter);
    });

    it("clears previously declared variables", async () => {
      const responses: CapturedResponse[] = [];

      adapter.setup(
        (r) =>
          responses.push({
            error: r.error,
            id: r.id,
            result: r.result as object,
          }),
        () => {
          /* noop */
        }
      );

      // Declare a variable in the first run
      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "const x = 42;" },
      });
      await new Promise((r) => setTimeout(r, 50));

      // Reset the context
      adapter.handleMessage({
        id: 2,
        jsonrpc: "2.0",
        method: EngineMethod.Reset,
      });
      await new Promise((r) => setTimeout(r, 50));

      // Re-declare same variable (should succeed)
      adapter.handleMessage({
        id: 3,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "const x = 99; x;" },
      });
      await new Promise((r) => setTimeout(r, 50));

      expect(responses[2].error).toBeUndefined();
      expect(responses[2].result).toEqual({
        executed: true,
        value: 99,
      });
    });

    it("fails if engine is not initialized", async () => {
      const freshAdapter = new QuickJSEngineAdapter();
      const responses: CapturedResponse[] = [];

      freshAdapter.setup(
        (r) =>
          responses.push({
            error: r.error,
            id: r.id,
            result: r.result as object,
          }),
        () => {
          /* noop */
        }
      );

      freshAdapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Reset,
      });
      await new Promise((r) => setTimeout(r, 50));

      expect(responses[0].error?.message).toBe("Engine not initialized");
    });

    it("preserves console and fetch after reset", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      // Reset the context
      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Reset,
      });
      await new Promise((r) => setTimeout(r, 50));

      // Verify console still works after reset
      adapter.handleMessage({
        id: 2,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "console.log('after reset');" },
      });
      await new Promise((r) => setTimeout(r, 50));

      expect(
        notifications.some((n) => {
          if (n.method !== EngineMethod.OutputBatch) {
            return false;
          }
          if (!Array.isArray(n.params?.data)) {
            return false;
          }
          const data = n.params.data as Array<{
            type: string;
            value?: string;
          }>;
          return data[0]?.value === "after reset";
        })
      ).toBe(true);
    });
  });

  describe("promise serialization", () => {
    beforeEach(async () => {
      await sendInitAndWait(adapter);
    });

    it("returns success when evalCode result is an unresolved Promise", async () => {
      const responses: CapturedResponse[] = [];

      adapter.setup(
        (r) =>
          responses.push({
            error: r.error,
            id: r.id,
            result: r.result as object,
          }),
        () => {
          /* noop */
        }
      );

      adapter.handleMessage({
        id: 10,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "new Promise(() => {})" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(responses).toHaveLength(1);
      expect(responses[0].error).toBeUndefined();
      expect(responses[0].result).toEqual({
        executed: true,
        value: undefined,
      });
    });

    it("returns success when evalCode result is a resolved Promise", async () => {
      const responses: CapturedResponse[] = [];

      adapter.setup(
        (r) =>
          responses.push({
            error: r.error,
            id: r.id,
            result: r.result as object,
          }),
        () => {
          /* noop */
        }
      );

      adapter.handleMessage({
        id: 11,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "Promise.resolve(42)" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(responses).toHaveLength(1);
      expect(responses[0].error).toBeUndefined();
      expect(responses[0].result).toMatchObject({ executed: true });
    });

    it("does not crash on Promise.reject as last expression", async () => {
      const responses: CapturedResponse[] = [];

      adapter.setup(
        (r) =>
          responses.push({
            error: r.error,
            id: r.id,
            result: r.result as object,
          }),
        () => {
          /* noop */
        }
      );

      adapter.handleMessage({
        id: 12,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "Promise.reject('oops')" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(responses).toHaveLength(1);
      expect(responses[0].error).toBeUndefined();
      expect(responses[0].result).toMatchObject({ executed: true });
    });
  });

  describe("fetch async lifecycle", () => {
    let originalFetch: typeof globalThis.fetch;

    beforeEach(async () => {
      originalFetch = globalThis.fetch;
      await sendInitAndWait(adapter);
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it("awaits async fetch and emits console output before RUN resolves", async () => {
      globalThis.fetch = () =>
        new Promise((resolve) => {
          setTimeout(
            () =>
              resolve({
                ok: true,
                status: 200,
                text: async () => JSON.stringify({ msg: "hello" }),
              } as Response),
            30
          );
        });

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      const eventOrder: string[] = [];
      wireAdapter(adapter, responses, notifications, eventOrder);

      const runPromise = sendRequest(adapter, {
        id: 20,
        method: EngineMethod.Run,
        params: {
          code: 'fetch("http://test.com").then(r => r.json()).then(d => console.log(d.msg));',
        },
      });

      // RUN must remain active while fetch is still in flight.
      await new Promise((r) => setTimeout(r, 10));
      expect(responses).toHaveLength(0);

      const response = await runPromise;
      expect(response.error).toBeUndefined();
      expect(response.result).toMatchObject({ executed: true });
      expect(eventOrder).toEqual(["batch", "response:ok:20"]);

      const logNotification = notifications.find(
        (n) => n.method === EngineMethod.OutputBatch && n.params?.type === "log"
      );
      expect(logNotification).toBeDefined();
      expect(logNotification?.params?.data).toEqual([
        { type: "string", value: "hello" },
      ]);
    });

    it("emits console output for fetch().then(r => r.text())", async () => {
      globalThis.fetch = async () =>
        ({
          ok: true,
          status: 200,
          text: async () => "plain text response",
        }) as Response;

      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 21,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: 'fetch("http://test.com").then(r => r.text()).then(t => console.log(t));',
        },
      });

      await new Promise((r) => setTimeout(r, 200));

      const logNotification = notifications.find(
        (n) => n.method === EngineMethod.OutputBatch && n.params?.type === "log"
      );
      expect(logNotification).toBeDefined();
      expect(logNotification?.params?.data).toEqual([
        { type: "string", value: "plain text response" },
      ]);
    });

    it("handles fetch network error without crashing the engine", async () => {
      globalThis.fetch = () => Promise.reject(new Error("Network failure"));

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        (r) =>
          responses.push({
            error: r.error,
            id: r.id,
            result: r.result as object,
          }),
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 22,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: 'fetch("http://bad.url").catch(e => console.error(e));',
        },
      });

      await new Promise((r) => setTimeout(r, 200));

      // Run should succeed (the promise itself is the return value)
      expect(responses).toHaveLength(1);
      expect(responses[0].error).toBeUndefined();

      // The .catch handler should have emitted an error log
      const errorNotification = notifications.find(
        (n) =>
          n.method === EngineMethod.OutputBatch && n.params?.type === "error"
      );
      expect(errorNotification).toBeDefined();
    });

    it("executes chained .then() microtasks in order", async () => {
      globalThis.fetch = async () =>
        ({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ step: 1 }),
        }) as Response;

      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 23,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
            fetch("http://test.com")
              .then(r => r.json())
              .then(d => { console.log("step1", d.step); return d.step + 1; })
              .then(v => console.log("step2", v));
          `,
        },
      });

      await new Promise((r) => setTimeout(r, 200));

      const logs = notifications.filter(
        (n) => n.method === EngineMethod.OutputBatch && n.params?.type === "log"
      );

      expect(logs).toHaveLength(2);
      expect(logs[0].params?.data).toEqual([
        { type: "string", value: "step1" },
        { type: "number", value: 1 },
      ]);
      expect(logs[1].params?.data).toEqual([
        { type: "string", value: "step2" },
        { type: "number", value: 2 },
      ]);
    });
  });

  describe("console.group / groupCollapsed / groupEnd", () => {
    beforeEach(async () => {
      await sendInitAndWait(adapter);
    });

    it("console.group emits 'group' notification with label token", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 30,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: 'console.group("Outer");' },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications).toHaveLength(1);
      expect(notifications[0].method).toBe(EngineMethod.OutputBatch);
      expect(notifications[0].params?.type).toBe("group");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "Outer" },
      ]);
    });

    it("console.group with no arguments emits empty token array", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 31,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "console.group();" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications[0].params?.type).toBe("group");
      expect(notifications[0].params?.data).toEqual([]);
    });

    it("console.groupCollapsed emits 'groupCollapsed' notification", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 32,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: 'console.groupCollapsed("Collapsed");' },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications[0].params?.type).toBe("groupCollapsed");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "Collapsed" },
      ]);
    });

    it("console.groupEnd emits 'groupEnd' notification with empty token array", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 33,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: "console.groupEnd();" },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications[0].params?.type).toBe("groupEnd");
      expect(notifications[0].params?.data).toEqual([]);
    });

    it("group sequence emits expected notification types in order", async () => {
      const notifications: CapturedNotification[] = [];

      adapter.setup(
        () => {
          /* noop */
        },
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 34,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: [
            'console.group("outer");',
            'console.log("child");',
            "console.groupEnd();",
          ].join("\n"),
        },
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(notifications).toHaveLength(3);
      expect(notifications[0].params?.type).toBe("group");
      expect(notifications[1].params?.type).toBe("log");
      expect(notifications[2].params?.type).toBe("groupEnd");
    });
  });

  describe("console extended methods (trace, time, count, assert)", () => {
    beforeEach(async () => {
      await sendInitAndWait(adapter);
    });

    it("console.assert emits 'assert' notification with formatted error message when condition is false", async () => {
      const notifications: CapturedNotification[] = [];
      adapter.setup(
        () => undefined,
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 40,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: 'console.assert(false, "Expected %d", 42);' },
      });

      await new Promise((r) => setTimeout(r, 50));
      expect(notifications).toHaveLength(1);
      expect(notifications[0].params?.type).toBe("assert");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "Assertion failed: Expected 42" },
      ]);
    });

    it("console.assert does not emit when condition is true", async () => {
      const notifications: CapturedNotification[] = [];
      adapter.setup(
        () => undefined,
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 41,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: 'console.assert(true, "Expected %d", 42);' },
      });

      await new Promise((r) => setTimeout(r, 50));
      expect(notifications).toHaveLength(0);
    });

    it("console.time, timeLog, timeEnd emit appropriate notifications", async () => {
      const notifications: CapturedNotification[] = [];
      adapter.setup(
        () => undefined,
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 42,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: [
            'console.time("foo");',
            'console.timeLog("foo", "step");',
            'console.timeEnd("foo");',
          ].join("\n"),
        },
      });

      await new Promise((r) => setTimeout(r, 50));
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
      const notifications: CapturedNotification[] = [];
      adapter.setup(
        () => undefined,
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 43,
        jsonrpc: "2.0",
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

      await new Promise((r) => setTimeout(r, 50));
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
      const notifications: CapturedNotification[] = [];
      adapter.setup(
        () => undefined,
        (m, p, transfer) =>
          captureDecodedNotification(notifications, m, p, transfer)
      );

      adapter.handleMessage({
        id: 44,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: 'function myTrace() { console.trace("here"); } myTrace();',
        },
      });

      await new Promise((r) => setTimeout(r, 50));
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

      await new Promise((r) => setTimeout(r, 50));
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

      await new Promise((r) => setTimeout(r, 50));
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

      await new Promise((r) => setTimeout(r, 50));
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
      let resolveInit!: () => void;
      const initDone = new Promise<void>((resolve) => {
        resolveInit = resolve;
      });

      adapter.setup(
        (response) => {
          eventOrder.push(`response:${String(response.id)}`);
          if (response.id === 1) {
            resolveInit();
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

      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await initDone;

      eventOrder.length = 0;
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
      await new Promise((r) => setTimeout(r, 200));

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
      let resolveInit!: () => void;
      const initDone = new Promise<void>((resolve) => {
        resolveInit = resolve;
      });

      adapter.setup(
        (response) => {
          events.push("response");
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
            events.push("batch");
          }
        }
      );

      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await initDone;

      events.length = 0;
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
      await new Promise((r) => setTimeout(r, 50));

      expect(batches.length).toBeGreaterThanOrEqual(2);
      expect(batches[0].byteLength).toBeGreaterThanOrEqual(64 * 1024);
      expect(events.at(-1)).toBe("response");
    });

    it("amortizes performance.now() checks every 32 emits and flushes after 16 ms", async () => {
      const currentTimeMs = 100;
      const perfSpy = vi
        .spyOn(performance, "now")
        .mockImplementation(() => currentTimeMs);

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
            for (let i = 0; i < 65; i++) {
              console.log(i);
            }
          `,
        },
      });

      // Emit 1 sets batch start time, emit 33 and emit 65 read clock => 3 calls total.
      expect(perfSpy.mock.calls.length).toBeLessThanOrEqual(4);
      expect(batches).toHaveLength(1);
      expect(batches[0].count).toBe(65);

      // Now verify an elapsed >= 16 ms interval triggers an inline flush on the 33rd emit.
      batches.length = 0;
      let calls = 0;
      perfSpy.mockImplementation(() => {
        calls += 1;
        return calls >= 2 ? 120 : 100;
      });
      adapter.handleMessage({
        id: 3,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
            for (let i = 0; i < 34; i++) {
              console.log(i);
            }
          `,
        },
      });

      expect(batches).toHaveLength(2);
      expect(batches[0].count).toBe(33);
      expect(batches[1].count).toBe(1);

      perfSpy.mockRestore();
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
      await new Promise((r) => setTimeout(r, 50));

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
      await new Promise((r) => setTimeout(r, 120));

      expect(eventOrder).toEqual(["batch", "response:error:4"]);
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "before timeout" },
      ]);
    });

    it("encodes all-primitive calls as BinaryPrimitiveTokens and collections as RawQuickJsJsonTokens with zero worker JSON.parse calls", async () => {
      const rawBatches: EngineOutputBatchPayload[] = [];
      const jsonParseSpy = vi.spyOn(JSON, "parse");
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
            rawBatches.push(params);
          }
        }
      );

      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await initDone;

      jsonParseSpy.mockClear();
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
      await new Promise((r) => setTimeout(r, 50));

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
        (method, params, transfer) =>
          captureDecodedNotification(notifications, method, params, transfer)
      );

      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await initDone;

      adapter.handleMessage({
        id: 2,
        jsonrpc: "2.0",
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
      await new Promise((r) => setTimeout(r, 150));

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
        (method, params, transfer) =>
          captureDecodedNotification(notifications, method, params, transfer)
      );

      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await initDone;

      adapter.handleMessage({
        id: 2,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: "console.log(typeof globalThis.__glyphide_emit_primitives__, typeof globalThis.__glyphide_emit_json__);",
        },
      });
      await new Promise((r) => setTimeout(r, 50));

      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "undefined" },
        { type: "string", value: "undefined" },
      ]);
    });

    it("does not split surrogate pairs when truncating long strings and emits no extra batch on reset or dispose", async () => {
      const notifications: CapturedNotification[] = [];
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
        (method, params, transfer) =>
          captureDecodedNotification(notifications, method, params, transfer)
      );

      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await initDone;

      adapter.handleMessage({
        id: 2,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `console.log("a".repeat(${MAX_STRING_LENGTH - 1}) + "\\u{1F600}tail");`,
        },
      });
      await new Promise((r) => setTimeout(r, 50));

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
      adapter.handleMessage({
        id: 3,
        jsonrpc: "2.0",
        method: EngineMethod.Reset,
      });
      await new Promise((r) => setTimeout(r, 50));
      adapter.dispose();

      expect(notifications).toHaveLength(0);
    });
  });

  describe("module loading resilience", () => {
    function sendInitAndWaitResponse(
      targetAdapter: Pick<QuickJSEngineAdapter, "handleMessage" | "setup">,
      requestId: string
    ): Promise<CapturedResponse> {
      return new Promise<CapturedResponse>((resolveResponse) => {
        targetAdapter.setup(
          (response) => {
            resolveResponse({
              error: response.error,
              id: response.id,
              result: response.result as object,
            });
          },
          () => {
            /* noop */
          }
        );
        targetAdapter.handleMessage({
          id: requestId,
          jsonrpc: "2.0",
          method: EngineMethod.Init,
        });
      });
    }

    it("resets cached module promise after load failure so subsequent INIT retries", async () => {
      vi.resetModules();
      const { default: releaseSync } = await import(
        "@jitl/quickjs-wasmfile-release-sync"
      );
      const {
        QuickJSEngineAdapter: FreshAdapter,
        preloadQuickJSModule: freshPreload,
      } = await import("./quickjs-adapter.ts");

      const realImportLoader = releaseSync.importModuleLoader.bind(releaseSync);
      const importLoaderSpy = vi
        .spyOn(releaseSync, "importModuleLoader")
        .mockRejectedValueOnce(new Error("WASM load failed"))
        .mockImplementation(() => realImportLoader());

      const freshAdapter = new FreshAdapter();
      try {
        freshPreload();

        const firstResponse = await sendInitAndWaitResponse(
          freshAdapter,
          "init-fail"
        );
        expect(firstResponse.id).toBe("init-fail");
        expect(firstResponse.error?.message).toContain("WASM load failed");

        const retryResponse = await sendInitAndWaitResponse(
          freshAdapter,
          "init-retry"
        );
        expect(retryResponse.id).toBe("init-retry");
        expect(retryResponse.error).toBeUndefined();
        expect(retryResponse.result).toMatchObject({ id: "quickjs" });
        expect(importLoaderSpy).toHaveBeenCalledTimes(2);
      } finally {
        freshAdapter.dispose();
        importLoaderSpy.mockRestore();
      }
    });

    it.each([
      {
        label: ".default",
        wrap: (loader: EmscriptenModuleLoader<QuickJSEmscriptenModule>) => ({
          default: loader,
        }),
      },
      {
        label: ".default.default",
        wrap: (loader: EmscriptenModuleLoader<QuickJSEmscriptenModule>) => ({
          default: { default: loader },
        }),
      },
    ])("unwraps $label module loader exports", async ({ label, wrap }) => {
      vi.resetModules();
      const { default: releaseSync } = await import(
        "@jitl/quickjs-wasmfile-release-sync"
      );
      const { QuickJSEngineAdapter: FreshAdapter } = await import(
        "./quickjs-adapter.ts"
      );

      const realImportLoader = releaseSync.importModuleLoader.bind(releaseSync);
      const importLoaderSpy = vi
        .spyOn(releaseSync, "importModuleLoader")
        .mockImplementation(async () => {
          const loaded = await realImportLoader();
          let loaderFn: EmscriptenModuleLoader<QuickJSEmscriptenModule>;
          if (typeof loaded === "function") {
            loaderFn = loaded;
          } else if (typeof loaded.default === "function") {
            loaderFn = loaded.default;
          } else {
            loaderFn = loaded.default.default;
          }
          return wrap(loaderFn);
        });

      const freshAdapter = new FreshAdapter();
      try {
        const response = await sendInitAndWaitResponse(
          freshAdapter,
          `unwrap-${label}`
        );
        expect(response.id).toBe(`unwrap-${label}`);
        expect(response.error).toBeUndefined();
        expect(response.result).toMatchObject({ id: "quickjs" });
      } finally {
        freshAdapter.dispose();
        importLoaderSpy.mockRestore();
      }
    });
  });

  describe("fetch Host Bridge, HTTP/abort primitives, and network policy", () => {
    let originalFetch: typeof globalThis.fetch;

    const readLoggedJson = <T>(
      notifications: CapturedNotification[],
      index = 0
    ): T => {
      const data = notifications[index]?.params?.data as
        | Array<{ value: string }>
        | undefined;
      if (!data?.[0]) {
        throw new Error(`Expected logged JSON token at index ${index}`);
      }
      return JSON.parse(data[0].value) as T;
    };

    beforeEach(() => {
      originalFetch = globalThis.fetch;
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it("validates maxFetchResponseBytes during INIT and echoes confirmed value without poisoning prior config", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      const defaultInit = await sendRequest(adapter, {
        id: "fetch-init-default",
        method: EngineMethod.Init,
      });
      expect(defaultInit.result).toMatchObject({
        maxFetchResponseBytes: DEFAULT_MAX_FETCH_RESPONSE_BYTES,
      });

      const validInit = await sendRequest(adapter, {
        id: "fetch-init-valid",
        method: EngineMethod.Init,
        params: { maxFetchResponseBytes: 8192 },
      });
      expect(validInit.error).toBeUndefined();
      expect(validInit.result).toMatchObject({ maxFetchResponseBytes: 8192 });

      const invalidValues: unknown[] = [
        0,
        -1,
        MIN_MAX_FETCH_RESPONSE_BYTES - 1,
        1024.5,
        MAX_MAX_FETCH_RESPONSE_BYTES + 1,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        "4096",
        null,
      ];

      for (const [index, badValue] of invalidValues.entries()) {
        // biome-ignore lint/performance/noAwaitInLoops: Sequential RPC checks verify prior config stays intact
        const response = await sendRequest(adapter, {
          id: `fetch-init-bad-${index}`,
          method: EngineMethod.Init,
          params: { maxFetchResponseBytes: badValue as number },
        });
        expect(response.error?.message).toContain(
          "Invalid maxFetchResponseBytes"
        );
      }

      const keepInit = await sendRequest(adapter, {
        id: "fetch-init-keep",
        method: EngineMethod.Init,
        params: { maxFetchResponseBytes: undefined },
      });
      expect(keepInit.result).toMatchObject({ maxFetchResponseBytes: 8192 });

      const minInit = await sendRequest(adapter, {
        id: "fetch-init-min",
        method: EngineMethod.Init,
        params: { maxFetchResponseBytes: MIN_MAX_FETCH_RESPONSE_BYTES },
      });
      expect(minInit.result).toMatchObject({
        maxFetchResponseBytes: MIN_MAX_FETCH_RESPONSE_BYTES,
      });

      const maxInit = await sendRequest(adapter, {
        id: "fetch-init-max",
        method: EngineMethod.Init,
        params: { maxFetchResponseBytes: MAX_MAX_FETCH_RESPONSE_BYTES },
      });
      expect(maxInit.result).toMatchObject({
        maxFetchResponseBytes: MAX_MAX_FETCH_RESPONSE_BYTES,
      });
    });

    it("ignores allowPrivateNetwork passed in ENGINE.INIT RPC params and honors constructor-only option", async () => {
      const fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
      globalThis.fetch = fetchMock;

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, {
        id: "init-rpc-override",
        method: EngineMethod.Init,
        params: { allowPrivateNetwork: true } as never,
      });

      await sendRequest(adapter, {
        id: "run-blocked",
        method: EngineMethod.Run,
        params: {
          code: `
            fetch("http://127.0.0.1:8080/secret")
              .then(() => console.log("unexpected-allow"))
              .catch(err => console.log(err instanceof TypeError, err.message));
          `,
        },
      });

      expect(fetchMock).not.toHaveBeenCalled();
      expect(notifications[0]?.params?.data).toEqual([
        { type: "boolean", value: true },
        {
          type: "string",
          value:
            "Blocked by fetch network policy: IPv4 address '127.0.0.1' is not allowed.",
        },
      ]);

      const localAdapter = new QuickJSEngineAdapter({
        allowPrivateNetwork: true,
        maxFetchResponseBytes: 1024,
      });
      try {
        const localResponses: CapturedResponse[] = [];
        const localNotifications: CapturedNotification[] = [];
        wireAdapter(localAdapter, localResponses, localNotifications);
        await sendRequest(localAdapter, {
          id: "local-init",
          method: EngineMethod.Init,
        });

        await sendRequest(localAdapter, {
          id: "local-run",
          method: EngineMethod.Run,
          params: {
            code: `
              Promise.all([
                fetch("http://127.0.0.1:8080/ok", { headers: { Cookie: "a=b", "X-Keep": "1" } }).then(r => r.text()),
                fetch("file:///etc/passwd").catch(e => e.message),
                fetch("http://user:pass@127.0.0.1:8080/ok").catch(e => e.message),
              ]).then(results => console.log(JSON.stringify(results)));
            `,
          },
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [, passedInit] = fetchMock.mock.calls[0] as unknown as [
          string,
          RequestInit,
        ];
        const passedHeaders = passedInit.headers as Headers;
        expect(passedHeaders.get("cookie")).toBeNull();
        expect(passedHeaders.get("x-keep")).toBe("1");

        const parsed = readLoggedJson<string[]>(localNotifications);
        expect(parsed[0]).toBe("ok");
        expect(parsed[1]).toContain("protocol 'file:' is not allowed");
        expect(parsed[2]).toContain("embedded URL credentials");
      } finally {
        localAdapter.dispose();
      }
    });

    it("exposes DOMException, Headers, AbortController, AbortSignal, Response, and fetch after INIT and Reset without leaking bridges", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });

      const probeCode = `
        const leaked = Object.getOwnPropertyNames(globalThis).filter(k => k.startsWith("__glyphide_"));
        console.log(
          typeof DOMException,
          typeof Headers,
          typeof AbortController,
          typeof AbortSignal,
          typeof Response,
          typeof fetch,
          leaked.length
        );
      `;

      await sendRequest(adapter, {
        id: "run-1",
        method: EngineMethod.Run,
        params: { code: probeCode },
      });
      await sendRequest(adapter, { id: "reset", method: EngineMethod.Reset });
      await sendRequest(adapter, {
        id: "run-2",
        method: EngineMethod.Run,
        params: { code: probeCode },
      });

      const expected = [
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "string", value: "function" },
        { type: "number", value: 0 },
      ];
      expect(notifications[0]?.params?.data).toEqual(expected);
      expect(notifications[1]?.params?.data).toEqual(expected);
    });

    it("implements DOMException with Error inheritance, legacy codes, and console error tokenization", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run",
        method: EngineMethod.Run,
        params: {
          code: `
            const abortErr = new DOMException("aborted", "AbortError");
            const timeoutErr = new DOMException("timed out", "TimeoutError");
            const defaultErr = new DOMException();
            console.log(
              abortErr instanceof Error,
              abortErr instanceof DOMException,
              abortErr.name,
              abortErr.message,
              abortErr.code,
              DOMException.ABORT_ERR,
              timeoutErr.code,
              defaultErr.name,
              defaultErr.message,
              defaultErr.code,
              Object.prototype.toString.call(abortErr)
            );
            console.log(abortErr);
          `,
        },
      });

      expect(notifications[0]?.params?.data).toEqual([
        { type: "boolean", value: true },
        { type: "boolean", value: true },
        { type: "string", value: "AbortError" },
        { type: "string", value: "aborted" },
        { type: "number", value: 20 },
        { type: "number", value: 20 },
        { type: "number", value: 23 },
        { type: "string", value: "Error" },
        { type: "string", value: "" },
        { type: "number", value: 0 },
        { type: "string", value: "[object DOMException]" },
      ]);
      const errorData = notifications[1]?.params?.data as
        | ConsoleToken[]
        | undefined;
      const [errorToken] = errorData ?? [];
      expect(errorToken).toMatchObject({
        message: "aborted",
        name: "AbortError",
        type: "error",
      });
    });

    it("implements Headers with case-insensitive ops, comma joining, sorted iteration, and validation", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run",
        method: EngineMethod.Run,
        params: {
          code: `
            const h = new Headers({ "X-Z": "last", "Content-Type": "text/plain" });
            h.append("x-a", "1");
            h.append("X-A", "2");
            h.set("X-B", "  trimmed  ");
            const copied = new Headers(h);
            copied.delete("x-z");
            const pairs = [...copied.entries()];
            const seen = [];
            copied.forEach(function(value, name, target) {
              seen.push(name + "=" + value + ":" + (target === copied) + ":" + this.tag);
            }, { tag: "ok" });
            let badName = false;
            let badVal = false;
            try { h.set("Bad Header", "1"); } catch (e) { badName = e instanceof TypeError; }
            try { h.set("X-Ok", "a\\nb"); } catch (e) { badVal = e instanceof TypeError; }
            console.log(JSON.stringify({
              getA: h.get("X-a"),
              hasZ: copied.has("x-z"),
              pairs,
              keys: [...copied.keys()],
              values: [...copied.values()],
              seen,
              badName,
              badVal,
            }));
          `,
        },
      });

      const parsed = readLoggedJson<Record<string, unknown>>(notifications);
      expect(parsed).toEqual({
        badName: true,
        badVal: true,
        getA: "1, 2",
        hasZ: false,
        keys: ["content-type", "x-a", "x-b"],
        pairs: [
          ["content-type", "text/plain"],
          ["x-a", "1, 2"],
          ["x-b", "trimmed"],
        ],
        seen: [
          "content-type=text/plain:true:ok",
          "x-a=1, 2:true:ok",
          "x-b=trimmed:true:ok",
        ],
        values: ["text/plain", "1, 2", "trimmed"],
      });
    });

    it("implements AbortController and AbortSignal including abort(), timeout(), listeners, and throwIfAborted()", async () => {
      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run",
        method: EngineMethod.Run,
        params: {
          code: `
            let illegalCtor = false;
            try { new AbortSignal(); } catch (e) { illegalCtor = e instanceof TypeError; }

            const controller = new AbortController();
            const events = [];
            const onceListener = () => events.push("once");
            const removedListener = () => events.push("removed");
            controller.signal.onabort = (ev) => events.push("onabort:" + ev.type);
            controller.signal.addEventListener("abort", onceListener, { once: true });
            controller.signal.addEventListener("abort", removedListener);
            controller.signal.removeEventListener("abort", removedListener);
            controller.abort("custom-stop");
            controller.abort("ignored-second");

            let threwReason = null;
            try { controller.signal.throwIfAborted(); } catch (e) { threwReason = e; }

            const staticAborted = AbortSignal.abort();
            const timeoutSignal = AbortSignal.timeout(20);
            timeoutSignal.addEventListener("abort", () => {
              console.log(JSON.stringify({
                illegalCtor,
                aborted: controller.signal.aborted,
                reason: controller.signal.reason,
                threwReason,
                events,
                staticName: staticAborted.reason.name,
                timeoutAborted: timeoutSignal.aborted,
                timeoutName: timeoutSignal.reason.name,
              }));
            });
          `,
        },
      });

      const parsed = readLoggedJson<Record<string, unknown>>(notifications);
      expect(parsed).toEqual({
        aborted: true,
        events: ["onabort:abort", "once"],
        illegalCtor: true,
        reason: "custom-stop",
        staticName: "AbortError",
        threwReason: "custom-stop",
        timeoutAborted: true,
        timeoutName: "TimeoutError",
      });
    });

    it("does not stall RUN on an unused AbortSignal.timeout after a fast fetch resolves", async () => {
      globalThis.fetch = async () => new Response("fast", { status: 200 });

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });

      const startMs = Date.now();
      await sendRequest(adapter, {
        id: "fast-timeout-signal",
        method: EngineMethod.Run,
        params: {
          code: `
            fetch("https://example.com/fast", { signal: AbortSignal.timeout(5000) })
              .then(r => r.text())
              .then(t => console.log(t));
          `,
        },
      });
      const elapsedMs = Date.now() - startMs;

      expect(elapsedMs).toBeLessThan(1000);
      expect(notifications[0]?.params?.data).toEqual([
        { type: "string", value: "fast" },
      ]);
    });

    it("exposes full Response surface, enforces bodyUsed, clones cleanly, and parses JSON in guest code", async () => {
      globalThis.fetch = () => {
        const response = new Response('{"value":42}', {
          headers: {
            "Content-Type": "application/json",
            "Set-Cookie": "secret=1; HttpOnly",
            "Set-Cookie2": "legacy=2",
            "X-Test": "present",
          },
          status: 201,
          statusText: "Created",
        });
        Object.defineProperty(response, "url", {
          value: "https://example.com/final",
        });
        Object.defineProperty(response, "redirected", { value: true });
        return Promise.resolve(response);
      };

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run",
        method: EngineMethod.Run,
        params: {
          code: `
            fetch("https://example.com/start").then(async (res) => {
              const cloned = res.clone();
              const bufClone = res.clone();
              const textBefore = res.bodyUsed;
              const jsonData = await res.json();
              const usedAfter = res.bodyUsed;
              let doubleReadTypeError = false;
              let cloneAfterReadTypeError = false;
              try { await res.text(); } catch (e) { doubleReadTypeError = e instanceof TypeError; }
              try { res.clone(); } catch (e) { cloneAfterReadTypeError = e instanceof TypeError; }
              const rawText = await cloned.text();
              const buf = await bufClone.arrayBuffer();
              const userResp = new Response("not-json", { status: 200 });
              let guestSyntaxError = false;
              try { await userResp.json(); } catch (e) { guestSyntaxError = e instanceof SyntaxError; }
              console.log(JSON.stringify({
                ok: res.ok,
                status: res.status,
                statusText: res.statusText,
                url: res.url,
                redirected: res.redirected,
                type: res.type,
                isHeaders: res.headers instanceof Headers,
                xTest: res.headers.get("x-test"),
                setCookie: res.headers.get("set-cookie"),
                setCookie2: res.headers.get("set-cookie2"),
                textBefore,
                usedAfter,
                jsonData,
                rawText,
                byteLength: buf.byteLength,
                doubleReadTypeError,
                cloneAfterReadTypeError,
                guestSyntaxError,
              }));
            });
          `,
        },
      });

      const parsed = readLoggedJson<Record<string, unknown>>(notifications);
      expect(parsed).toEqual({
        byteLength: 12,
        cloneAfterReadTypeError: true,
        doubleReadTypeError: true,
        guestSyntaxError: true,
        isHeaders: true,
        jsonData: { value: 42 },
        ok: true,
        rawText: '{"value":42}',
        redirected: true,
        setCookie: null,
        setCookie2: null,
        status: 201,
        statusText: "Created",
        textBefore: false,
        type: "default",
        url: "https://example.com/final",
        usedAfter: true,
        xTest: "present",
      });
    });

    it("validates fetch arguments, forces safe RequestInit options, strips headers, and rejects with real Error instances", async () => {
      const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
        const bodyText =
          init?.body instanceof Uint8Array
            ? new TextDecoder().decode(init.body)
            : String(init?.body ?? "");
        return Promise.resolve(new Response(bodyText, { status: 200 }));
      });
      globalThis.fetch = fetchMock;

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run",
        method: EngineMethod.Run,
        params: {
          code: `
            Promise.all([
              fetch().catch(e => ({ isTypeError: e instanceof TypeError, msg: e.message })),
              fetch({ href: "https://example.com/url-like" }, {
                method: "POST",
                credentials: "include",
                mode: "no-cors",
                redirect: "manual",
                headers: {
                  Cookie: "session=1",
                  Authorization: "Bearer secret",
                  "Proxy-Authorization": "Basic xyz",
                  "X-Allowed": "yes",
                },
                body: new Uint8Array([65, 66, 67]),
              }).then(r => r.text()),
            ]).then(out => console.log(JSON.stringify(out)));
          `,
        },
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      expect(calledUrl).toBe("https://example.com/url-like");
      expect(calledInit.credentials).toBe("omit");
      expect(calledInit.mode).toBe("cors");
      expect(calledInit.redirect).toBe("follow");
      expect(calledInit.method).toBe("POST");
      const sentHeaders = calledInit.headers as Headers;
      expect(sentHeaders.get("cookie")).toBeNull();
      expect(sentHeaders.get("authorization")).toBeNull();
      expect(sentHeaders.get("proxy-authorization")).toBeNull();
      expect(sentHeaders.get("x-allowed")).toBe("yes");

      const parsed =
        readLoggedJson<[Record<string, unknown>, string]>(notifications);
      expect(parsed[0].isTypeError).toBe(true);
      expect(String(parsed[0].msg)).not.toContain("getString");
      expect(parsed[1]).toBe("ABC");
    });

    it("supports aborting in-flight fetch with init.signal (including pre-aborted and synchronous abort)", async () => {
      let hostAborted = false;
      const fetchMock = vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              hostAborted = true;
              reject(new DOMException("aborted", "AbortError"));
            });
          })
      );
      globalThis.fetch = fetchMock;

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run-abort",
        method: EngineMethod.Run,
        params: {
          code: `
            const pre = fetch("https://example.com/pre", { signal: AbortSignal.abort("pre") })
              .catch(e => "pre:" + e);

            const acSync = new AbortController();
            const syncAbort = fetch("https://example.com/sync", { signal: acSync.signal })
              .catch(e => "sync:" + e.name);
            acSync.abort();

            const acMid = new AbortController();
            const midAbort = fetch("https://example.com/mid", { signal: acMid.signal })
              .catch(e => "mid:" + e.name);
            setTimeout(() => acMid.abort(), 15);

            Promise.all([pre, syncAbort, midAbort]).then(res => console.log(JSON.stringify(res)));
          `,
        },
      });

      expect(hostAborted).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const parsed = readLoggedJson<string[]>(notifications);
      expect(parsed).toEqual(["pre:pre", "sync:AbortError", "mid:AbortError"]);
    });

    it("blocks private targets, IPv4-mapped IPv6, and private redirects before reading response body", async () => {
      const fetchMock = vi.fn(() => {
        let bodyRead = false;
        const response = {
          body: {
            cancel: () => Promise.resolve(),
            getReader: () => {
              bodyRead = true;
              throw new Error("Body must not be read for blocked redirect");
            },
          },
          headers: new Headers(),
          ok: true,
          redirected: true,
          status: 200,
          statusText: "OK",
          type: "basic",
          url: "http://[::ffff:7f00:1]/secret",
        } as unknown as Response;
        expect(bodyRead).toBe(false);
        return Promise.resolve(response);
      });
      globalThis.fetch = fetchMock;

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      await sendRequest(adapter, {
        id: "run-policy",
        method: EngineMethod.Run,
        params: {
          code: `
            const targets = [
              "file:///etc/passwd",
              "data:text/plain,hi",
              "https://user:pass@example.com/",
              "http://localhost./",
              "http://foo.localhost/",
              "http://printer.local/",
              "http://metadata.google.internal/",
              "http://10.0.0.1/",
              "http://100.64.0.1/",
              "http://169.254.169.254/",
              "http://172.16.0.1/",
              "http://192.168.1.1/",
              "http://[::1]/",
              "http://[fe80::1]/",
              "http://[fc00::1]/",
              "http://[::ffff:127.0.0.1]/",
              "http://[::ffff:a9fe:a9fe]/",
              "https://example.com/redirects-to-private",
            ];
            Promise.all(
              targets.map(url =>
                fetch(url).then(
                  () => "ALLOWED:" + url,
                  e => (e instanceof TypeError && e.message.includes("Blocked by fetch network policy")) ? "OK" : "BAD:" + url + ":" + e.message
                )
              )
            ).then(results => console.log(JSON.stringify(results)));
          `,
        },
      });

      // Only the redirect test reaches host fetch; all initial policy violations fail before network I/O.
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const parsed = readLoggedJson<string[]>(notifications);
      expect(parsed.every((item) => item === "OK")).toBe(true);
    });

    it("enforces maxFetchResponseBytes on Content-Length and chunked streams", async () => {
      let mode: "content-length" | "chunked" = "content-length";
      let chunkCanceled = false;
      globalThis.fetch = () => {
        if (mode === "content-length") {
          return Promise.resolve({
            body: {
              cancel: () => Promise.resolve(),
              getReader: () => {
                throw new Error("Should abort before reading stream");
              },
            },
            headers: new Headers([["content-length", "4096"]]),
            ok: true,
            redirected: false,
            status: 200,
            statusText: "OK",
            type: "basic",
            url: "https://example.com/big",
          } as unknown as Response);
        }
        const stream = new ReadableStream<Uint8Array>({
          cancel: () => {
            chunkCanceled = true;
          },
          pull: (controller) => {
            controller.enqueue(new Uint8Array(600).fill(0x42));
          },
        });
        return Promise.resolve(new Response(stream, { status: 200 }));
      };

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, {
        id: "init-cap",
        method: EngineMethod.Init,
        params: { maxFetchResponseBytes: 1024 },
      });

      await sendRequest(adapter, {
        id: "run-cl",
        method: EngineMethod.Run,
        params: {
          code: 'fetch("https://example.com/big").catch(e => console.log(e instanceof TypeError, e.message));',
        },
      });

      mode = "chunked";
      await sendRequest(adapter, {
        id: "run-chunked",
        method: EngineMethod.Run,
        params: {
          code: 'fetch("https://example.com/stream").catch(e => console.log(e instanceof TypeError, e.message));',
        },
      });

      expect(chunkCanceled).toBe(true);
      expect(notifications[0]?.params?.data).toEqual([
        { type: "boolean", value: true },
        {
          type: "string",
          value:
            "Blocked by fetch network policy: response size exceeds maximum limit of 1024 bytes.",
        },
      ]);
      expect(notifications[1]?.params?.data).toEqual([
        { type: "boolean", value: true },
        {
          type: "string",
          value:
            "Blocked by fetch network policy: response size exceeds maximum limit of 1024 bytes.",
        },
      ]);
    });

    it("cancels in-flight fetch cleanly on Reset, dispose, and timeout, and interrupts loops inside fetch().then()", async () => {
      let abortedCount = 0;
      globalThis.fetch = (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            abortedCount += 1;
            reject(new DOMException("aborted", "AbortError"));
          });
        });

      const responses: CapturedResponse[] = [];
      const notifications: CapturedNotification[] = [];
      wireAdapter(adapter, responses, notifications);

      await sendRequest(adapter, {
        id: "init-life",
        method: EngineMethod.Init,
        params: { timeout: 120 },
      });

      // Reset during in-flight fetch
      const resetRunPromise = sendRequest(adapter, {
        id: "run-reset",
        method: EngineMethod.Run,
        params: {
          code: 'fetch("https://example.com/hang").then(() => console.log("stale"));',
        },
      });
      await new Promise((r) => setTimeout(r, 15));
      const resetRes = await sendRequest(adapter, {
        id: "reset-mid",
        method: EngineMethod.Reset,
      });
      const resetRunRes = await resetRunPromise;
      expect(resetRes.error).toBeUndefined();
      expect(resetRunRes.error?.message).toMatch(CANCELED_BY_RESET_REGEX);
      expect(abortedCount).toBe(1);
      expect(notifications).toHaveLength(0);

      // Timeout during in-flight fetch keeps runtime healthy
      const timeoutRunRes = await sendRequest(adapter, {
        id: "run-timeout",
        method: EngineMethod.Run,
        params: {
          code: 'fetch("https://example.com/hang").then(() => console.log("late"));',
        },
      });
      expect(timeoutRunRes.error?.message).toMatch(INTERRUPTED_REGEX);
      expect(abortedCount).toBe(2);

      // Infinite loop inside fetch().then() obeys execution timeout
      globalThis.fetch = async () => new Response("go", { status: 200 });
      const loopRunRes = await sendRequest(adapter, {
        id: "run-loop",
        method: EngineMethod.Run,
        params: {
          code: 'fetch("https://example.com/go").then(() => { while (true) {} });',
        },
      });
      expect(loopRunRes.error?.message).toMatch(INTERRUPTED_REGEX);

      // Dispose during in-flight fetch exits cleanly with no JS_FreeRuntime abort
      globalThis.fetch = (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            abortedCount += 1;
            reject(new DOMException("aborted", "AbortError"));
          });
        });
      adapter.handleMessage({
        id: "run-dispose",
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: { code: 'fetch("https://example.com/hang");' },
      });
      await new Promise((r) => setTimeout(r, 15));
      expect(() => adapter.dispose()).not.toThrow();
      expect(abortedCount).toBe(3);
    });
  });
});
