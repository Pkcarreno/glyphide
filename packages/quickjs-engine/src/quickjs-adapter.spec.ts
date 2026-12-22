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

const INTERRUPTED_REGEX = /interrupted/iu;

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

const TIME_LOG_REGEX = /^foo: \d+ ms$/u;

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
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });

      // Wait for QuickJS init to complete
      await new Promise((r) => setTimeout(r, 50));

      expect(responses).toHaveLength(1);
      expect(responses[0].id).toBe(1);
      expect(responses[0].error).toBeUndefined();
      expect(responses[0].result).toMatchObject({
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
        maxOutputMemory: DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
        supportedLanguages: ["javascript"],
        timeout: 30_000,
      });
    });

    it("initializes cleanly after preloadQuickJSModule warms the WASM module", async () => {
      preloadQuickJSModule();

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
        id: "preload-init",
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(responses).toHaveLength(1);
      expect(responses[0].id).toBe("preload-init");
      expect(responses[0].error).toBeUndefined();
      expect(responses[0].result).toMatchObject({ id: "quickjs" });
    });
  });

  describe("run", () => {
    beforeEach(async () => {
      // Init before each run test
      adapter.setup(
        () => {
          /* noop */
        },
        () => {
          /* noop */
        }
      );
      adapter.handleMessage({
        id: "init",
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await new Promise((r) => setTimeout(r, 50));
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

    it("executes fetch polyfill correctly", async () => {
      // Mock global fetch for this test
      const originalFetch = globalThis.fetch;
      globalThis.fetch = async () =>
        ({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ success: true }),
        }) as Response;

      const responses: CapturedResponse[] = [];

      adapter.setup(
        (r) => responses.push({ id: r.id, result: r.result as object }),
        () => {
          /* noop */
        }
      );

      adapter.handleMessage({
        id: 7,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: `
          let result = null;
          fetch("http://test.com").then(r => r.json()).then(data => { result = data.success; });
          result;
        `,
        },
      });

      await new Promise((r) => setTimeout(r, 50));

      // In standard mode, the fetch promise won't be awaited by evalCode
      // the value returned immediately is null (initial value).
      expect(responses).toHaveLength(1);
      expect(responses[0].result).toEqual({ executed: true, value: null });

      globalThis.fetch = originalFetch;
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
      adapter.handleMessage({
        id: "init-short",
        jsonrpc: "2.0",
        method: EngineMethod.Init,
        params: { timeout: 100 },
      });
      await new Promise((r) => setTimeout(r, 50));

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

  describe("reset", () => {
    beforeEach(async () => {
      adapter.setup(
        () => {
          /* noop */
        },
        () => {
          /* noop */
        }
      );
      adapter.handleMessage({
        id: "init",
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await new Promise((r) => setTimeout(r, 50));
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
      adapter.setup(
        () => {
          /* noop */
        },
        () => {
          /* noop */
        }
      );
      adapter.handleMessage({
        id: "init",
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await new Promise((r) => setTimeout(r, 50));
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
      adapter.setup(
        () => {
          /* noop */
        },
        () => {
          /* noop */
        }
      );
      adapter.handleMessage({
        id: "init",
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await new Promise((r) => setTimeout(r, 50));
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it("emits console output after async fetch resolves", async () => {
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
        id: 20,
        jsonrpc: "2.0",
        method: EngineMethod.Run,
        params: {
          code: 'fetch("http://test.com").then(r => r.json()).then(d => console.log(d.msg));',
        },
      });

      // Run response should arrive immediately without error
      await new Promise((r) => setTimeout(r, 20));
      expect(responses).toHaveLength(1);
      expect(responses[0].error).toBeUndefined();
      expect(responses[0].result).toMatchObject({ executed: true });

      // Wait for the async fetch + microtasks to complete
      await new Promise((r) => setTimeout(r, 200));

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
      adapter.setup(
        () => {
          /* noop */
        },
        () => {
          /* noop */
        }
      );
      adapter.handleMessage({
        id: "init",
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await new Promise((r) => setTimeout(r, 50));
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
      adapter.setup(
        () => {
          /* noop */
        },
        () => {
          /* noop */
        }
      );
      adapter.handleMessage({
        id: "init",
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await new Promise((r) => setTimeout(r, 50));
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
      const responses: CapturedResponse[] = [];
      adapter.setup(
        (r) => responses.push(r),
        () => undefined
      );

      adapter.handleMessage({
        id: "req-qjs-1",
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });

      await new Promise((r) => setTimeout(r, 50));

      expect(responses).toHaveLength(1);
      expect(responses[0].id).toBe("req-qjs-1");
      expect(responses[0].id).not.toBeUndefined();
    });

    it("validates maxOutputMemory during INIT and echoes confirmed value without poisoning prior config", async () => {
      const responses: CapturedResponse[] = [];
      adapter.setup(
        (r) => responses.push({ error: r.error, id: r.id, result: r.result }),
        () => undefined
      );

      adapter.handleMessage({
        id: "init-valid",
        jsonrpc: "2.0",
        method: EngineMethod.Init,
        params: { maxOutputMemory: 16 * 1024 * 1024 },
      });
      await new Promise((r) => setTimeout(r, 50));

      expect(responses[0].error).toBeUndefined();
      expect(responses[0].result).toMatchObject({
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
        adapter.handleMessage({
          id: `init-bad-${index}`,
          jsonrpc: "2.0",
          method: EngineMethod.Init,
          params: { maxOutputMemory: badValue as number },
        });
      }
      await new Promise((r) => setTimeout(r, 50));

      for (let index = 0; index < invalidValues.length; index += 1) {
        const res = responses.find((entry) => entry.id === `init-bad-${index}`);
        expect(res?.error?.message).toContain("Invalid maxOutputMemory");
      }

      // Passing undefined preserves the previous valid maxOutputMemory.
      adapter.handleMessage({
        id: "init-keep",
        jsonrpc: "2.0",
        method: EngineMethod.Init,
        params: { maxOutputMemory: undefined },
      });
      await new Promise((r) => setTimeout(r, 50));

      const keepResponse = responses.find((entry) => entry.id === "init-keep");
      expect(keepResponse?.error).toBeUndefined();
      expect(keepResponse?.result).toMatchObject({
        maxOutputMemory: 16 * 1024 * 1024,
      });

      // Exact upper bound (1 GB) is accepted.
      adapter.handleMessage({
        id: "init-max",
        jsonrpc: "2.0",
        method: EngineMethod.Init,
        params: { maxOutputMemory: MAX_OUTPUT_MEMORY_BYTES },
      });
      await new Promise((r) => setTimeout(r, 50));

      const maxResponse = responses.find((entry) => entry.id === "init-max");
      expect(maxResponse?.error).toBeUndefined();
      expect(maxResponse?.result).toMatchObject({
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

      adapter.setup(
        (response) => {
          eventOrder.push(`response:${String(response.id)}`);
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
      await new Promise((r) => setTimeout(r, 50));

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

      adapter.setup(
        () => events.push("response"),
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
      await new Promise((r) => setTimeout(r, 50));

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

      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await new Promise((r) => setTimeout(r, 50));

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

      adapter.setup(
        (response) => {
          eventOrder.push(
            `response:${response.error ? "error" : "ok"}:${String(response.id)}`
          );
        },
        (method, params, transfer) => {
          eventOrder.push("batch");
          captureDecodedNotification(notifications, method, params, transfer);
        }
      );

      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await new Promise((r) => setTimeout(r, 50));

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
      adapter.handleMessage({
        id: 3,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
        params: { timeout: 60 },
      });
      await new Promise((r) => setTimeout(r, 50));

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

      adapter.setup(
        () => undefined,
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
      await new Promise((r) => setTimeout(r, 50));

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
      adapter.setup(
        () => undefined,
        (method, params, transfer) =>
          captureDecodedNotification(notifications, method, params, transfer)
      );

      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await new Promise((r) => setTimeout(r, 50));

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
      adapter.setup(
        () => undefined,
        (method, params, transfer) =>
          captureDecodedNotification(notifications, method, params, transfer)
      );

      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await new Promise((r) => setTimeout(r, 50));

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
      adapter.setup(
        () => undefined,
        (method, params, transfer) =>
          captureDecodedNotification(notifications, method, params, transfer)
      );

      adapter.handleMessage({
        id: 1,
        jsonrpc: "2.0",
        method: EngineMethod.Init,
      });
      await new Promise((r) => setTimeout(r, 50));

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
});
