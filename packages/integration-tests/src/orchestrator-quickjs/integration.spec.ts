import { EngineOrchestrator } from "@glyphide/orchestrator";
import {
  DEFAULT_MAX_FETCH_RESPONSE_BYTES,
  DEFAULT_MAX_TIMERS,
  MAX_MAX_FETCH_RESPONSE_BYTES,
  MAX_MAX_TIMERS,
} from "@glyphide/quickjs-engine/types";
import {
  DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
  MAX_OUTPUT_MEMORY_BYTES,
} from "@glyphide/rpc-protocol/constants";
import { decodeOutputBatch } from "@glyphide/rpc-protocol/output-batch";
import type { EngineOutputBatchPayload } from "@glyphide/rpc-protocol/types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createQuickJSWorker } from "./setup/quickjs-worker-factory.ts";

describe("Orchestrator + QuickJS Engine Integration", () => {
  let orchestrator: EngineOrchestrator;

  beforeEach(() => {
    orchestrator = new EngineOrchestrator({
      createWorker: createQuickJSWorker,
    });
  });

  afterEach(() => {
    orchestrator.terminate();
  });

  describe("init", () => {
    it("returns capabilities from QuickJS engine", async () => {
      const config = await orchestrator.init();

      expect(config).toHaveProperty("timeout", 30_000);
      expect(config).toHaveProperty(
        "maxOutputMemory",
        DEFAULT_MAX_OUTPUT_MEMORY_BYTES
      );
      expect(config).toHaveProperty(
        "maxFetchResponseBytes",
        DEFAULT_MAX_FETCH_RESPONSE_BYTES
      );
      expect(config).toHaveProperty("maxTimers", DEFAULT_MAX_TIMERS);
      expect(config).toHaveProperty("isStateful", true);
      expect(config).toHaveProperty("isInterruptible", true);
      expect(config.outputTypes).toContain("log");
    });

    it("echoes custom valid maxOutputMemory and rejects invalid values", async () => {
      const customConfig = await orchestrator.init({
        maxOutputMemory: 32 * 1024 * 1024,
      });
      expect(customConfig.maxOutputMemory).toBe(32 * 1024 * 1024);

      await expect(orchestrator.init({ maxOutputMemory: 0 })).rejects.toThrow(
        "Invalid maxOutputMemory"
      );
      await expect(
        orchestrator.init({ maxOutputMemory: MAX_OUTPUT_MEMORY_BYTES + 1 })
      ).rejects.toThrow("Invalid maxOutputMemory");
    });

    it("echoes custom valid maxTimers and rejects invalid values", async () => {
      const customConfig = await orchestrator.init({ maxTimers: 128 });
      expect(customConfig).toHaveProperty("maxTimers", 128);

      await expect(orchestrator.init({ maxTimers: 0 })).rejects.toThrow(
        "Invalid maxTimers"
      );
      await expect(
        orchestrator.init({ maxTimers: MAX_MAX_TIMERS + 1 })
      ).rejects.toThrow("Invalid maxTimers");
      await expect(orchestrator.init({ maxTimers: 1.5 })).rejects.toThrow(
        "Invalid maxTimers"
      );
    });

    it("echoes custom valid maxFetchResponseBytes and rejects invalid values", async () => {
      const customConfig = await orchestrator.init({
        maxFetchResponseBytes: 8192,
      });
      expect(customConfig).toHaveProperty("maxFetchResponseBytes", 8192);

      await expect(
        orchestrator.init({ maxFetchResponseBytes: 0 })
      ).rejects.toThrow("Invalid maxFetchResponseBytes");
      await expect(
        orchestrator.init({
          maxFetchResponseBytes: MAX_MAX_FETCH_RESPONSE_BYTES + 1,
        })
      ).rejects.toThrow("Invalid maxFetchResponseBytes");
      await expect(
        orchestrator.init({ maxFetchResponseBytes: 1024.5 })
      ).rejects.toThrow("Invalid maxFetchResponseBytes");
    });
  });

  describe("run", () => {
    it("executes code and resolves successfully", async () => {
      await orchestrator.init();
      await expect(orchestrator.run("1 + 1")).resolves.not.toThrow();
    });

    it("throws if execution fails inside the engine (SyntaxError)", async () => {
      await orchestrator.init();
      await expect(orchestrator.run("bad code {")).rejects.toThrow(
        "SyntaxError"
      );
    });

    it("delivers runtime errors thrown during execution", async () => {
      await orchestrator.init();
      await expect(
        orchestrator.run("throw new Error('Explosion in user script')")
      ).rejects.toThrow("Error: Explosion in user script");
    });

    it("delivers reference errors for undefined identifiers", async () => {
      await orchestrator.init();
      await expect(orchestrator.run("undefinedVariableRef()")).rejects.toThrow(
        "ReferenceError"
      );
    });

    it("delivers type errors for invalid operations", async () => {
      await orchestrator.init();
      await expect(
        orchestrator.run("const obj = null; obj.doAction();")
      ).rejects.toThrow("TypeError");
    });

    it("terminates execution if it times out (infinite loop)", async () => {
      // QuickJS uses an internal interrupt handler, so it doesn't block the main thread
      // like Micropython does. It will gracefully throw an 'interrupted' error from within WASM.
      await orchestrator.init({ timeout: 100 });
      const runPromise = orchestrator.run("while(true) {}");

      await expect(runPromise).rejects.toThrow("interrupted");

      // Orchestrator remains fully usable without needing a hard restart
      await expect(orchestrator.run("1 + 1")).resolves.toBeUndefined();
    });

    it("awaits setTimeout and self-clearing setInterval until idle before resolving", async () => {
      const outputs: Array<{ data: unknown; type: string }> = [];
      orchestrator = new EngineOrchestrator({
        createWorker: createQuickJSWorker,
        events: {
          onOutput: (payload) =>
            outputs.push({ data: payload.data, type: payload.type }),
        },
      });

      await orchestrator.init();
      await orchestrator.run(`
        setTimeout(() => console.log("timer-done"), 20);
        let ticks = 0;
        const id = setInterval(() => {
          ticks += 1;
          console.log("tick-" + ticks);
          if (ticks === 2) clearInterval(id);
        }, 15);
      `);

      const logs = outputs
        .filter((output) => output.type === "log")
        .map((output) => (output.data as Array<{ value: unknown }>)[0]?.value);
      expect(logs).toContain("timer-done");
      expect(logs).toContain("tick-1");
      expect(logs).toContain("tick-2");
    });

    it("times out cleanly on endless setInterval and infinite loop inside setTimeout", async () => {
      await orchestrator.init({ timeout: 100 });
      await expect(
        orchestrator.run("setInterval(() => {}, 20);")
      ).rejects.toThrow("interrupted");
      await expect(
        orchestrator.run("setTimeout(() => { while (true) {} }, 10);")
      ).rejects.toThrow("interrupted");
      await expect(orchestrator.run("1 + 1")).resolves.toBeUndefined();
    });
  });

  describe("notifications", () => {
    it("emits log output with structured tokens", async () => {
      const outputs: Array<{ data: unknown; type: string }> = [];

      orchestrator = new EngineOrchestrator({
        createWorker: createQuickJSWorker,
        events: {
          onOutput: (payload) =>
            outputs.push({
              data: payload.data,
              type: payload.type,
            }),
        },
      });

      await orchestrator.init();
      await orchestrator.run("console.log('hello from quickjs')");

      expect(outputs).toHaveLength(1);
      expect(outputs[0].type).toBe("log");
      expect(outputs[0].data).toEqual([
        { type: "string", value: "hello from quickjs" },
      ]);
    });

    it("captures structured tokens across multiple console channels", async () => {
      const outputs: Array<{ data: unknown; type: string }> = [];

      orchestrator = new EngineOrchestrator({
        createWorker: createQuickJSWorker,
        events: {
          onOutput: (payload) =>
            outputs.push({
              data: payload.data,
              type: payload.type,
            }),
        },
      });

      await orchestrator.init();
      await orchestrator.run(`
        console.warn("warning message");
        console.error("error message");
        console.info("info message");
      `);

      expect(outputs).toHaveLength(3);
      expect(outputs[0]).toEqual({
        data: [{ type: "string", value: "warning message" }],
        type: "warn",
      });
      expect(outputs[1]).toEqual({
        data: [{ type: "string", value: "error message" }],
        type: "error",
      });
      expect(outputs[2]).toEqual({
        data: [{ type: "string", value: "info message" }],
        type: "info",
      });
    });

    it("captures structured tokens for complex data structures", async () => {
      const outputs: Array<{ data: unknown; type: string }> = [];

      orchestrator = new EngineOrchestrator({
        createWorker: createQuickJSWorker,
        events: {
          onOutput: (payload) =>
            outputs.push({
              data: payload.data,
              type: payload.type,
            }),
        },
      });

      await orchestrator.init();
      await orchestrator.run("console.log([1, 2], { active: true });");

      expect(outputs).toHaveLength(1);
      expect(outputs[0].type).toBe("log");
      expect(outputs[0].data).toEqual([
        {
          elements: [
            { type: "number", value: 1 },
            { type: "number", value: 2 },
          ],
          length: 2,
          type: "array",
        },
        {
          properties: {
            active: { type: "boolean", value: true },
          },
          type: "object",
        },
      ]);
    });

    it("retains 100% of a 6,000-log burst via onOutputBatch and onOutput fallback", async () => {
      const batches: EngineOutputBatchPayload[] = [];
      const batchOrchestrator = new EngineOrchestrator({
        createWorker: createQuickJSWorker,
        events: {
          onOutputBatch: (batch) => batches.push(batch),
        },
      });
      try {
        await batchOrchestrator.init();
        await batchOrchestrator.run(`
          for (let i = 0; i < 6000; i++) {
            console.log("batch-" + i);
          }
        `);

        const decoded = batches.flatMap((batch) => decodeOutputBatch(batch));
        expect(decoded).toHaveLength(6000);
        expect(decoded[0].data).toEqual([{ type: "string", value: "batch-0" }]);
        expect(decoded[5999].data).toEqual([
          { type: "string", value: "batch-5999" },
        ]);
      } finally {
        batchOrchestrator.terminate();
      }

      const fallbackOutputs: Array<{ data: unknown; type: string }> = [];
      const fallbackOrchestrator = new EngineOrchestrator({
        createWorker: createQuickJSWorker,
        events: {
          onOutput: (payload) =>
            fallbackOutputs.push({ data: payload.data, type: payload.type }),
        },
      });
      try {
        await fallbackOrchestrator.init();
        await fallbackOrchestrator.run(`
          for (let i = 0; i < 6000; i++) {
            console.log("fallback-" + i);
          }
        `);

        expect(fallbackOutputs).toHaveLength(6000);
        expect(fallbackOutputs[0].data).toEqual([
          { type: "string", value: "fallback-0" },
        ]);
        expect(fallbackOutputs[5999].data).toEqual([
          { type: "string", value: "fallback-5999" },
        ]);
      } finally {
        fallbackOrchestrator.terminate();
      }
    });

    it("delivers flushed logs before run() rejects on runtime error", async () => {
      const outputs: Array<{ data: unknown; type: string }> = [];

      orchestrator = new EngineOrchestrator({
        createWorker: createQuickJSWorker,
        events: {
          onOutput: (payload) =>
            outputs.push({ data: payload.data, type: payload.type }),
        },
      });

      await orchestrator.init();
      await expect(
        orchestrator.run(`
          console.log("before-error");
          throw new Error("boom");
        `)
      ).rejects.toThrow("Error: boom");

      expect(outputs).toEqual([
        { data: [{ type: "string", value: "before-error" }], type: "log" },
      ]);
    });

    it("preserves primitive fidelity and enforces truncation caps end-to-end", async () => {
      const outputs: Array<{ data: unknown; type: string }> = [];

      orchestrator = new EngineOrchestrator({
        createWorker: createQuickJSWorker,
        events: {
          onOutput: (payload) =>
            outputs.push({ data: payload.data, type: payload.type }),
        },
      });

      await orchestrator.init();
      await orchestrator.run(`
        console.log("label", 42, true, null, undefined, 99n);
        let deep = {};
        for (let i = 0; i < 12; i++) deep = { next: deep };
        console.log(deep);
        const wide = {};
        for (let i = 0; i < 1010; i++) wide["p" + i] = i;
        console.log(wide);
        console.log("z".repeat(70000));
      `);

      expect(outputs).toHaveLength(4);
      expect(outputs[0].data).toEqual([
        { type: "string", value: "label" },
        { type: "number", value: 42 },
        { type: "boolean", value: true },
        { type: "null" },
        { type: "undefined" },
        { type: "bigint", value: "99" },
      ]);

      let [cursor] = outputs[1].data as Record<string, unknown>[];
      let depth = 0;
      while (cursor.type === "object") {
        const properties = cursor.properties as Record<string, unknown>;
        depth += 1;
        cursor = properties.next as Record<string, unknown>;
      }
      expect(depth).toBe(8);
      expect(cursor).toEqual({
        type: "string",
        value: "[Truncated: max depth]",
      });

      const [wideToken] = outputs[2].data as Record<string, unknown>[];
      const wideProps = wideToken.properties as Record<string, unknown>;
      expect(Object.keys(wideProps)).toHaveLength(1001);
      expect(wideProps["[Truncated]"]).toEqual({
        type: "string",
        value: "[Truncated: 10 more properties]",
      });

      const [strToken] = outputs[3].data as { value: string }[];
      expect(strToken.value.endsWith("… [Truncated]")).toBe(true);
    });
  });

  describe("interrupt", () => {
    it("stops execution and triggers log notification", async () => {
      const outputs: Array<{ content: string; type: string }> = [];

      orchestrator = new EngineOrchestrator({
        createWorker: createQuickJSWorker,
        events: {
          onOutput: (payload) =>
            outputs.push({
              content: String(payload.data ?? ""),
              type: payload.type,
            }),
        },
      });

      await orchestrator.init();

      // Start execution that will take some time
      let runError: Error | undefined;
      const runPromise = orchestrator
        .run(`
        let i = 0;
        while(true) { i++; }
      `)
        .catch((e) => {
          runError = e;
        });

      // Send interrupt
      await orchestrator.interrupt();

      await runPromise;
      expect(runError).toBeDefined();
      expect(runError?.message).toBe("Execution failed: Worker terminated");

      // Wait briefly for notification
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(
        outputs.some(
          (o) => o.type === "system" && o.content === "Execution interrupted"
        )
      ).toBe(true);
    });

    it("interrupts an active endless setInterval and recovers cleanly", async () => {
      const outputs: Array<{ data: unknown; type: string }> = [];
      orchestrator = new EngineOrchestrator({
        createWorker: createQuickJSWorker,
        events: {
          onOutput: (payload) =>
            outputs.push({ data: payload.data, type: payload.type }),
        },
      });

      await orchestrator.init();

      let runError: Error | undefined;
      const runPromise = orchestrator
        .run('setInterval(() => console.log("iv-tick"), 25);')
        .catch((error: Error) => {
          runError = error;
        });

      await new Promise((resolve) => setTimeout(resolve, 40));
      await orchestrator.interrupt();
      await runPromise;

      expect(runError?.message).toBe("Execution failed: Worker terminated");
      expect(
        outputs.some(
          (output) =>
            output.type === "system" && output.data === "Execution interrupted"
        )
      ).toBe(true);

      const countAfterInterrupt = outputs.filter(
        (output) => output.type === "log"
      ).length;
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(outputs.filter((output) => output.type === "log")).toHaveLength(
        countAfterInterrupt
      );

      await orchestrator.run('console.log("recovered-after-interval");');
      expect(
        outputs.some(
          (output) =>
            output.type === "log" &&
            JSON.stringify(output.data).includes("recovered-after-interval")
        )
      ).toBe(true);
    });
  });

  describe("terminate", () => {
    it("kills worker immediately without throwing", async () => {
      await orchestrator.init();
      expect(() => orchestrator.terminate()).not.toThrow();
      expect(() => orchestrator.terminate()).not.toThrow();
    });

    it("rejects pending runs when forcefully terminated", async () => {
      await orchestrator.init();
      // Wait, standard mode doesn't await JS promises, so it will finish immediately.
      // But we can terminate right after calling run.
      const runPromise = orchestrator.run(`
        let i = 0;
        while(i < 10000000) { i++; }
      `);
      orchestrator.terminate();

      await expect(runPromise).rejects.toThrow();
    });
  });

  describe("reset", () => {
    it("clears context state but retains runtime stability, properly reloading console", async () => {
      const outputs: Array<{ content: string; type: string }> = [];

      orchestrator = new EngineOrchestrator({
        createWorker: createQuickJSWorker,
        events: {
          onOutput: (payload) =>
            outputs.push({
              content: JSON.stringify(payload.data),
              type: payload.type,
            }),
        },
      });

      await orchestrator.init();

      // Mutate global state
      await orchestrator.run("globalThis.X = 42;");

      // Reset engine
      await orchestrator.reset();

      // Ensure global state was cleared
      await orchestrator.run("console.log(typeof globalThis.X);");

      // We expect 1 log containing 'undefined'
      expect(outputs).toHaveLength(1);
      expect(outputs[0].type).toBe("log");
      // ConsoleToken output format
      expect(outputs[0].content).toEqual(
        JSON.stringify([{ type: "string", value: "undefined" }])
      );
    });

    it("rejects an active timer run cleanly on reset and emits no stale output", async () => {
      const outputs: Array<{ data: unknown; type: string }> = [];
      orchestrator = new EngineOrchestrator({
        createWorker: createQuickJSWorker,
        events: {
          onOutput: (payload) =>
            outputs.push({ data: payload.data, type: payload.type }),
        },
      });

      await orchestrator.init();

      const runPromise = orchestrator.run(`
        setTimeout(() => console.log("stale-timeout"), 60);
        setInterval(() => console.log("stale-interval"), 40);
      `);
      const runRejection = expect(runPromise).rejects.toThrow("reset");
      await new Promise((resolve) => setTimeout(resolve, 15));

      await orchestrator.reset();
      await runRejection;

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(outputs).toHaveLength(0);

      await orchestrator.run('setTimeout(() => console.log("fresh-ok"), 15);');
      expect(outputs).toHaveLength(1);
      expect(JSON.stringify(outputs[0].data)).toContain("fresh-ok");
    });
  });
});
