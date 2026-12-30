/**
 * Unit tests for QuickJSEngineAdapter core lifecycle and scheduling.
 */

import {
  DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
  EngineMethod,
} from "@glyphide/rpc-protocol/constants";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CapturedNotification,
  CapturedResponse,
} from "./quickjs-adapter.test-helpers.ts";
import {
  CANCELED_BY_RESET_REGEX,
  INTERRUPTED_REGEX,
  sendInitAndWait,
  sendRequest,
  wireAdapter,
} from "./quickjs-adapter.test-helpers.ts";
import {
  preloadQuickJSModule,
  QuickJSEngineAdapter,
} from "./quickjs-adapter.ts";
import type { ConsoleToken } from "./types.ts";
import {
  DEFAULT_MAX_FETCH_RESPONSE_BYTES,
  DEFAULT_MAX_TIMERS,
  MAX_MAX_TIMERS,
} from "./types.ts";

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
    let responses: CapturedResponse[];
    let notifications: CapturedNotification[];

    beforeEach(async () => {
      responses = [];
      notifications = [];
      wireAdapter(adapter, responses, notifications);
      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      responses.length = 0;
      notifications.length = 0;
    });

    it("executes code and returns result", async () => {
      const response = await sendRequest(adapter, {
        id: 4,
        method: EngineMethod.Run,
        params: { code: "1 + 1" },
      });

      expect(responses).toHaveLength(1);
      expect(response.id).toBe(4);
      expect(response.result).toEqual({ executed: true, value: 2 });
    });

    it("emits log notification with structured tokens", async () => {
      await sendRequest(adapter, {
        id: 5,
        method: EngineMethod.Run,
        params: { code: "console.log('hello', 'world');" },
      });

      expect(notifications).toHaveLength(1);
      expect(notifications[0].method).toBe(EngineMethod.OutputBatch);
      expect(notifications[0].params?.type).toBe("log");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "hello" },
        { type: "string", value: "world" },
      ]);
    });

    it("tokenizes primitives correctly", async () => {
      await sendRequest(adapter, {
        id: 5,
        method: EngineMethod.Run,
        params: { code: "console.log(42, true, null, undefined);" },
      });

      expect(notifications[0].params?.data).toEqual([
        { type: "number", value: 42 },
        { type: "boolean", value: true },
        { type: "null" },
        { type: "undefined" },
      ]);
    });

    it("tokenizes objects and arrays", async () => {
      await sendRequest(adapter, {
        id: 5,
        method: EngineMethod.Run,
        params: { code: "console.log({ a: 1 }, [1, 'two']);" },
      });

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
      await sendRequest(adapter, {
        id: 5,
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
      await sendRequest(adapter, {
        id: 5,
        method: EngineMethod.Run,
        params: { code: "const a = {}; a.self = a; console.log(a);" },
      });

      expect(notifications).toHaveLength(1);
      const tokens = notifications[0].params?.data as Array<{
        type: string;
        properties?: Record<string, { type: string }>;
      }>;
      expect(tokens[0].type).toBe("object");
      expect(tokens[0].properties?.self).toEqual({ type: "circular" });
    });

    it("tokenizes functions with name", async () => {
      await sendRequest(adapter, {
        id: 5,
        method: EngineMethod.Run,
        params: {
          code: "function myFn() {}; console.log(myFn);",
        },
      });

      expect(notifications[0].params?.data).toEqual([
        { name: "myFn", source: "function myFn() {}", type: "function" },
      ]);
    });

    it("applies WHATWG format specifiers", async () => {
      await sendRequest(adapter, {
        id: 5,
        method: EngineMethod.Run,
        params: {
          code: 'console.log("Hello %s, you are %d", "World", 42);',
        },
      });

      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "Hello World, you are 42" },
      ]);
    });

    it("preserves console method type for error", async () => {
      await sendRequest(adapter, {
        id: 5,
        method: EngineMethod.Run,
        params: { code: "console.error('oops');" },
      });

      expect(notifications[0].params?.type).toBe("error");
    });

    it("returns error on syntax error", async () => {
      const response = await sendRequest(adapter, {
        id: 6,
        method: EngineMethod.Run,
        params: { code: "invalid code {" },
      });

      expect(responses).toHaveLength(1);
      expect(response.id).toBe(6);
      expect(response.error).toBeDefined();
      expect(response.error?.message).toContain("SyntaxError");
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
      await sendRequest(adapter, {
        id: 8,
        method: EngineMethod.Run,
        params: { code: "console.debug('debug message');" },
      });

      expect(notifications).toHaveLength(1);
      expect(notifications[0].method).toBe(EngineMethod.OutputBatch);
      expect(notifications[0].params?.type).toBe("debug");
      expect(notifications[0].params?.data).toEqual([
        { type: "string", value: "debug message" },
      ]);
    });

    it("emits table notification with structured tokens", async () => {
      await sendRequest(adapter, {
        id: 9,
        method: EngineMethod.Run,
        params: { code: "console.table([{a: 1}]);" },
      });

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
      await sendRequest(adapter, {
        id: "init-short",
        method: EngineMethod.Init,
        params: { timeout: 100 },
      });
      responses.length = 0;

      // The runtime's setInterruptHandler will throw an InternalError inside the WASM environment
      // which we intercept and pass back via the RPC protocol
      const response = await sendRequest(adapter, {
        id: 99,
        method: EngineMethod.Run,
        params: { code: "while(true) {}" },
      });

      expect(responses).toHaveLength(1);
      expect(response.id).toBe(99);
      expect(response.error).toBeDefined();
      expect(response.error?.message).toMatch(INTERRUPTED_REGEX);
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
    let responses: CapturedResponse[];
    let notifications: CapturedNotification[];

    beforeEach(async () => {
      responses = [];
      notifications = [];
      wireAdapter(adapter, responses, notifications);
      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      responses.length = 0;
      notifications.length = 0;
    });

    it("clears previously declared variables", async () => {
      await sendRequest(adapter, {
        id: 1,
        method: EngineMethod.Run,
        params: { code: "const x = 42;" },
      });

      await sendRequest(adapter, {
        id: 2,
        method: EngineMethod.Reset,
      });

      const response = await sendRequest(adapter, {
        id: 3,
        method: EngineMethod.Run,
        params: { code: "const x = 99; x;" },
      });

      expect(response.error).toBeUndefined();
      expect(response.result).toEqual({
        executed: true,
        value: 99,
      });
    });

    it("fails if engine is not initialized", async () => {
      const freshAdapter = new QuickJSEngineAdapter();
      const freshResponses: CapturedResponse[] = [];
      wireAdapter(freshAdapter, freshResponses, []);

      const response = await sendRequest(freshAdapter, {
        id: 1,
        method: EngineMethod.Reset,
      });

      expect(response.error?.message).toBe("Engine not initialized");
    });

    it("preserves console and fetch after reset", async () => {
      await sendRequest(adapter, {
        id: 1,
        method: EngineMethod.Reset,
      });

      await sendRequest(adapter, {
        id: 2,
        method: EngineMethod.Run,
        params: { code: "console.log('after reset');" },
      });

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
    let responses: CapturedResponse[];

    beforeEach(async () => {
      responses = [];
      wireAdapter(adapter, responses, []);
      await sendRequest(adapter, { id: "init", method: EngineMethod.Init });
      responses.length = 0;
    });

    it("returns success when evalCode result is an unresolved Promise", async () => {
      const response = await sendRequest(adapter, {
        id: 10,
        method: EngineMethod.Run,
        params: { code: "new Promise(() => {})" },
      });

      expect(responses).toHaveLength(1);
      expect(response.error).toBeUndefined();
      expect(response.result).toEqual({
        executed: true,
        value: undefined,
      });
    });

    it("returns success when evalCode result is a resolved Promise", async () => {
      const response = await sendRequest(adapter, {
        id: 11,
        method: EngineMethod.Run,
        params: { code: "Promise.resolve(42)" },
      });

      expect(responses).toHaveLength(1);
      expect(response.error).toBeUndefined();
      expect(response.result).toMatchObject({ executed: true });
    });

    it("does not crash on Promise.reject as last expression", async () => {
      const response = await sendRequest(adapter, {
        id: 12,
        method: EngineMethod.Run,
        params: { code: "Promise.reject('oops')" },
      });

      expect(responses).toHaveLength(1);
      expect(response.error).toBeUndefined();
      expect(response.result).toMatchObject({ executed: true });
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
      const realCompile = WebAssembly.compile.bind(WebAssembly);
      const compileSpy = vi
        .spyOn(WebAssembly, "compile")
        .mockRejectedValueOnce(new Error("WASM load failed"))
        .mockImplementation((bytes) => realCompile(bytes));

      const {
        QuickJSEngineAdapter: FreshAdapter,
        preloadQuickJSModule: freshPreload,
      } = await import("./quickjs-adapter.ts");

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
        expect(compileSpy).toHaveBeenCalledTimes(2);
      } finally {
        freshAdapter.dispose();
        compileSpy.mockRestore();
      }
    });

    it("falls back to fetch and WebAssembly.compile when compileStreaming rejects in browser mode", async () => {
      vi.resetModules();
      const fs = await import("node:fs/promises");
      const { createRequire } = await import("node:module");
      const require = createRequire(import.meta.url);
      const wasmBytes = await fs.readFile(
        require.resolve("quickjs-wasi/quickjs.wasm")
      );

      const originalProcess = globalThis.process;
      const originalFetch = globalThis.fetch;
      const originalCompileStreaming = WebAssembly.compileStreaming;
      const compileStreamingMock = vi
        .fn()
        .mockRejectedValueOnce(new Error("streaming unsupported"));
      const fetchMock = vi.fn(
        async () =>
          new Response(new Uint8Array(wasmBytes), {
            headers: { "content-type": "application/octet-stream" },
            status: 200,
          })
      );

      try {
        vi.stubGlobal("process", undefined);
        vi.stubGlobal("fetch", fetchMock);
        WebAssembly.compileStreaming = compileStreamingMock;

        const { loadQuickJSWasmModule } = await import("./wasm-loader.ts");
        const module = await loadQuickJSWasmModule();
        expect(module).toBeInstanceOf(WebAssembly.Module);
        expect(compileStreamingMock).toHaveBeenCalledTimes(1);
        expect(fetchMock).toHaveBeenCalledTimes(2);
      } finally {
        vi.stubGlobal("process", originalProcess);
        vi.stubGlobal("fetch", originalFetch);
        WebAssembly.compileStreaming = originalCompileStreaming;
        vi.unstubAllGlobals();
      }
    });
  });
});
