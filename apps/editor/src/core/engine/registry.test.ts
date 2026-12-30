// @vitest-environment node
import {
  DEFAULT_MAX_FETCH_RESPONSE_BYTES,
  DEFAULT_MAX_TIMERS,
} from "@glyphide/quickjs-engine/types";
import { DEFAULT_MAX_OUTPUT_MEMORY_BYTES } from "@glyphide/rpc-protocol/constants";
import { describe, expect, it } from "vitest";
import { PYTHON_DEFAULT_BUFFER_CODE } from "../data/python-default-buffer-code.ts";
import { QUICKJS_DEFAULT_BUFFER_CODE } from "../data/quickjs-default-buffer-code.ts";
import { quickjsEngineDefinition } from "./definitions/quickjs.ts";
import { createEngineRegistry, getEngineEntries } from "./registry.ts";

describe("EngineRegistry", () => {
  it("initializes with default engines", () => {
    const registry = createEngineRegistry();
    expect(registry.engines.length).toBe(3);
    expect(registry.engines.some((e) => e.id === "micropython")).toBe(true);
    expect(registry.engines.some((e) => e.id === "quickjs")).toBe(true);
    expect(registry.engines.some((e) => e.id === "mock")).toBe(true);
  });

  it("retrieves a definition by ID", () => {
    const registry = createEngineRegistry();
    const def = registry.getDefinition("mock");
    expect(def.id).toBe("mock");
    expect(def.label).toBe("Mock Test Engine");
  });

  it("throws when getting an unknown definition", () => {
    const registry = createEngineRegistry();
    expect(() => registry.getDefinition("unknown" as "mock")).toThrowError(
      'Unknown engine: "unknown"'
    );
  });

  it("loads factories correctly (mock, quickjs, micropython)", async () => {
    const registry = createEngineRegistry();
    const mockFactory = await registry.loadFactory("mock");
    const quickjsFactory = await registry.loadFactory("quickjs");
    const micropythonFactory = await registry.loadFactory("micropython");
    expect(typeof mockFactory).toBe("function");
    expect(typeof quickjsFactory).toBe("function");
    expect(typeof micropythonFactory).toBe("function");
  });

  it("expands engines into entries", () => {
    const registry = createEngineRegistry();
    const entries = getEngineEntries(registry);
    expect(entries.length).toBeGreaterThanOrEqual(3);
    expect(
      entries.some(
        (e) => e.engineId === "micropython" && e.language === "python"
      )
    ).toBe(true);
    expect(
      entries.some(
        (e) => e.engineId === "quickjs" && e.language === "javascript"
      )
    ).toBe(true);
    expect(
      entries.some((e) => e.engineId === "mock" && e.language === "plaintext")
    ).toBe(true);
  });

  describe("Per-engine default buffer code", () => {
    it("quickjs definition exposes QUICKJS_DEFAULT_BUFFER_CODE as defaultBufferCode", () => {
      const def = createEngineRegistry().getDefinition("quickjs");
      expect(def.defaultBufferCode).toBe(QUICKJS_DEFAULT_BUFFER_CODE);
    });

    it("micropython definition exposes PYTHON_DEFAULT_BUFFER_CODE as defaultBufferCode", () => {
      const def = createEngineRegistry().getDefinition("micropython");
      expect(def.defaultBufferCode).toBe(PYTHON_DEFAULT_BUFFER_CODE);
    });

    it("mock definition does NOT define a defaultBufferCode (dev-only)", () => {
      const def = createEngineRegistry().getDefinition("mock");
      expect(def.defaultBufferCode).toBeUndefined();
    });
  });

  describe("File extension resolution (resolveByExtension)", () => {
    it("quickjs definition defines ['.js'] file extension", () => {
      const def = createEngineRegistry().getDefinition("quickjs");
      expect(def.fileExtensions).toEqual([".js"]);
    });

    it("micropython definition defines ['.py'] file extension", () => {
      const def = createEngineRegistry().getDefinition("micropython");
      expect(def.fileExtensions).toEqual([".py"]);
    });

    it("resolves '.js' to quickjs engine with javascript language", () => {
      const registry = createEngineRegistry();
      expect(registry.resolveByExtension(".js")).toEqual({
        engineId: "quickjs",
        language: "javascript",
      });
    });

    it("resolves '.py' to micropython engine with python language", () => {
      const registry = createEngineRegistry();
      expect(registry.resolveByExtension(".py")).toEqual({
        engineId: "micropython",
        language: "python",
      });
    });

    it("is case-insensitive when resolving extensions (e.g. .JS or .PY)", () => {
      const registry = createEngineRegistry();
      expect(registry.resolveByExtension(".JS")).toEqual({
        engineId: "quickjs",
        language: "javascript",
      });
      expect(registry.resolveByExtension(".Py")).toEqual({
        engineId: "micropython",
        language: "python",
      });
    });

    it("resolves extensions without leading dot (e.g. 'js' or 'py')", () => {
      const registry = createEngineRegistry();
      expect(registry.resolveByExtension("js")).toEqual({
        engineId: "quickjs",
        language: "javascript",
      });
      expect(registry.resolveByExtension("py")).toEqual({
        engineId: "micropython",
        language: "python",
      });
    });

    it("returns null for unsupported extensions or empty input", () => {
      const registry = createEngineRegistry();
      expect(registry.resolveByExtension(".txt")).toBeNull();
      expect(registry.resolveByExtension(".json")).toBeNull();
      expect(registry.resolveByExtension("")).toBeNull();
    });

    it("exposes all supported extensions across engines without duplicates", () => {
      const registry = createEngineRegistry();
      expect(registry.supportedExtensions).toEqual([".py", ".js"]);
    });
  });
});

function makeEntry(type: string, data: unknown) {
  return { data, id: 0, timestamp: 0, type };
}

describe("Engine output formatters", () => {
  const registry = createEngineRegistry();

  describe("each engine has an outputFormatter defined", () => {
    it.each(["quickjs", "micropython", "mock"])(
      "%s engine has outputFormatter",
      (engineId) => {
        const engineDefinition = registry.getDefinition(engineId);
        expect(engineDefinition.outputFormatter).toBeDefined();
      }
    );
  });

  describe("QuickJS formatter", () => {
    const quickjsDefinition = registry.getDefinition("quickjs");
    if (!quickjsDefinition.outputFormatter) {
      throw new Error("QuickJS outputFormatter missing");
    }
    const formatter = quickjsDefinition.outputFormatter;

    it("returns tokens when data is a ConsoleToken array", () => {
      const tokens = [{ type: "number", value: 42 }];
      const result = formatter.format(makeEntry("log", tokens));
      expect(result.variant).toBe("log");
      expect(result.tokens).toEqual(tokens);
      expect(result.text).toBeUndefined();
    });

    it("maps warn type to warn variant with tokens", () => {
      const tokens = [{ type: "string", value: "oops" }];
      const result = formatter.format(makeEntry("warn", tokens));
      expect(result.variant).toBe("warn");
    });

    it("maps error type to error variant with tokens", () => {
      const tokens = [{ type: "string", value: "fail" }];
      const result = formatter.format(makeEntry("error", tokens));
      expect(result.variant).toBe("error");
    });

    it("falls back to text when data is a plain string (not ConsoleToken[])", () => {
      const result = formatter.format(makeEntry("log", "plain string"));
      expect(result.variant).toBe("log");
      expect(result.text).toBe("plain string");
      expect(result.tokens).toBeUndefined();
    });

    it("falls back to text when data is null", () => {
      const result = formatter.format(makeEntry("log", null));
      expect(result.text).toBeDefined();
      expect(result.tokens).toBeUndefined();
    });

    it("renders system entry as system variant with text", () => {
      const result = formatter.format(makeEntry("system", "Engine ready."));
      expect(result.variant).toBe("system");
      expect(result.text).toBe("Engine ready.");
      expect(result.tokens).toBeUndefined();
    });
  });

  describe("MicroPython formatter", () => {
    const micropythonDefinition = registry.getDefinition("micropython");
    if (!micropythonDefinition.outputFormatter) {
      throw new Error("MicroPython outputFormatter missing");
    }
    const formatter = micropythonDefinition.outputFormatter;

    it("maps stdout to log variant", () => {
      const result = formatter.format(makeEntry("stdout", "hello"));
      expect(result.variant).toBe("log");
      expect(result.text).toBe("hello");
    });

    it("maps stderr to error variant", () => {
      const result = formatter.format(makeEntry("stderr", "TypeError"));
      expect(result.variant).toBe("error");
      expect(result.text).toBe("TypeError");
    });

    it("maps system to system variant", () => {
      const result = formatter.format(makeEntry("system", "Initializing..."));
      expect(result.variant).toBe("system");
    });

    it("falls back to defaultFormat for unknown type", () => {
      const result = formatter.format(makeEntry("unknown-type", "msg"));
      expect(result.variant).toBe("log");
    });
  });

  describe("Mock formatter", () => {
    const mockDefinition = registry.getDefinition("mock");
    if (!mockDefinition.outputFormatter) {
      throw new Error("Mock outputFormatter missing");
    }
    const formatter = mockDefinition.outputFormatter;

    it("maps log to log variant", () => {
      const result = formatter.format(makeEntry("log", "test"));
      expect(result.variant).toBe("log");
    });

    it("maps print to log variant", () => {
      const result = formatter.format(makeEntry("print", "test"));
      expect(result.variant).toBe("log");
    });

    it("maps warn to warn variant", () => {
      const result = formatter.format(makeEntry("warn", "test"));
      expect(result.variant).toBe("warn");
    });

    it("maps system to system variant", () => {
      const result = formatter.format(makeEntry("system", "msg"));
      expect(result.variant).toBe("system");
    });

    it("falls back to defaultFormat for unknown type", () => {
      const result = formatter.format(makeEntry("unknown-type", "msg"));
      expect(result.variant).toBe("log");
    });
  });

  describe("Engine parameter descriptors and default init params", () => {
    it("configures default maxOutputMemory of 64 MB and omits maxOutputRate for quickjs and micropython", () => {
      const quickjsDef = registry.getDefinition("quickjs");
      const micropythonDef = registry.getDefinition("micropython");

      expect(quickjsDef.defaultInitParams.maxOutputMemory).toBe(
        DEFAULT_MAX_OUTPUT_MEMORY_BYTES
      );
      expect(micropythonDef.defaultInitParams.maxOutputMemory).toBe(
        DEFAULT_MAX_OUTPUT_MEMORY_BYTES
      );
      expect("maxOutputRate" in quickjsDef.defaultInitParams).toBe(false);
      expect("maxOutputRate" in micropythonDef.defaultInitParams).toBe(false);
    });

    it("includes maxOutputMemory parameter descriptor with MB conversion for quickjs and micropython", () => {
      const quickjsDef = registry.getDefinition("quickjs");
      const micropythonDef = registry.getDefinition("micropython");

      const qjsParam = quickjsDef.paramDescriptors.find(
        (p) => p.key === "maxOutputMemory"
      );
      const mpParam = micropythonDef.paramDescriptors.find(
        (p) => p.key === "maxOutputMemory"
      );

      for (const param of [qjsParam, mpParam]) {
        expect(param).toBeDefined();
        expect(param?.label).toBe("Max Output Memory (MB)");
        expect(param?.inputType).toBe("compact-number");
        expect(param?.isEditable).toBe(true);
        expect(param?.inputProps).toEqual({ max: 512, min: 16, step: 16 });
        expect(param?.toView?.(64 * 1024 * 1024)).toBe(64);
        expect(param?.toModel?.(128)).toBe(128 * 1024 * 1024);
      }

      expect(
        quickjsDef.paramDescriptors.some((p) => p.key === "maxOutputRate")
      ).toBe(false);
      expect(
        micropythonDef.paramDescriptors.some((p) => p.key === "maxOutputRate")
      ).toBe(false);
    });

    it("configures QuickJS-only default maxTimers and maxFetchResponseBytes", () => {
      const quickjsDefinition = registry.getDefinition("quickjs");
      const micropythonDefinition = registry.getDefinition("micropython");
      const mockDefinition = registry.getDefinition("mock");

      expect(quickjsEngineDefinition.defaultInitParams.maxTimers).toBe(
        DEFAULT_MAX_TIMERS
      );
      expect(quickjsEngineDefinition.defaultInitParams.maxTimers).toBe(1024);
      expect(
        quickjsEngineDefinition.defaultInitParams.maxFetchResponseBytes
      ).toBe(DEFAULT_MAX_FETCH_RESPONSE_BYTES);
      expect(
        quickjsEngineDefinition.defaultInitParams.maxFetchResponseBytes
      ).toBe(4 * 1024 * 1024);
      expect(quickjsDefinition.defaultInitParams).toMatchObject({
        maxFetchResponseBytes: DEFAULT_MAX_FETCH_RESPONSE_BYTES,
        maxTimers: DEFAULT_MAX_TIMERS,
      });

      for (const nonQuickjsDefinition of [
        micropythonDefinition,
        mockDefinition,
      ]) {
        expect("maxTimers" in nonQuickjsDefinition.defaultInitParams).toBe(
          false
        );
        expect(
          "maxFetchResponseBytes" in nonQuickjsDefinition.defaultInitParams
        ).toBe(false);
      }
    });

    it("exposes maxTimers and maxFetchResponseBytes descriptors only for QuickJS", () => {
      const quickjsDefinition = registry.getDefinition("quickjs");
      const micropythonDefinition = registry.getDefinition("micropython");
      const mockDefinition = registry.getDefinition("mock");

      const timersDescriptor = quickjsDefinition.paramDescriptors.find(
        (descriptor) => descriptor.key === "maxTimers"
      );
      expect(timersDescriptor).toBeDefined();
      expect(timersDescriptor?.label).toBe("Max Active Timers");
      expect(timersDescriptor?.inputType).toBe("compact-number");
      expect(timersDescriptor?.isEditable).toBe(true);
      expect(timersDescriptor?.inputProps).toEqual({
        max: 4096,
        min: 16,
        step: 64,
      });
      expect(timersDescriptor?.toView).toBeUndefined();
      expect(timersDescriptor?.toModel).toBeUndefined();

      const fetchResponseDescriptor = quickjsDefinition.paramDescriptors.find(
        (descriptor) => descriptor.key === "maxFetchResponseBytes"
      );
      expect(fetchResponseDescriptor).toBeDefined();
      expect(fetchResponseDescriptor?.label).toBe("Max Fetch Response (MB)");
      expect(fetchResponseDescriptor?.inputType).toBe("compact-number");
      expect(fetchResponseDescriptor?.isEditable).toBe(true);
      expect(fetchResponseDescriptor?.inputProps).toEqual({
        max: 64,
        min: 1,
        step: 1,
      });
      expect(fetchResponseDescriptor?.toView?.(4 * 1024 * 1024)).toBe(4);
      expect(fetchResponseDescriptor?.toModel?.(8)).toBe(8 * 1024 * 1024);

      for (const nonQuickjsDefinition of [
        micropythonDefinition,
        mockDefinition,
      ]) {
        expect(
          nonQuickjsDefinition.paramDescriptors.some(
            (descriptor) => descriptor.key === "maxTimers"
          )
        ).toBe(false);
        expect(
          nonQuickjsDefinition.paramDescriptors.some(
            (descriptor) => descriptor.key === "maxFetchResponseBytes"
          )
        ).toBe(false);
      }
    });

    it.each(["quickjs", "micropython", "mock"])(
      "validates confirmed timeout values via %s descriptor",
      (engineId) => {
        const descriptor = registry
          .getDefinition(engineId)
          .paramDescriptors.find((item) => item.key === "timeout");

        expect(descriptor?.parseConfirmed).toBeTypeOf("function");
        expect(descriptor?.parseConfirmed?.(1)).toBe(1);
        expect(descriptor?.parseConfirmed?.(30_000)).toBe(30_000);
        expect(descriptor?.parseConfirmed?.(1.5)).toBe(1.5);
        for (const invalidValue of [
          0,
          -1,
          Number.NaN,
          Number.POSITIVE_INFINITY,
          "1000",
          null,
          undefined,
        ]) {
          expect(descriptor?.parseConfirmed?.(invalidValue)).toBeUndefined();
        }
      }
    );

    it.each(["quickjs", "micropython"])(
      "validates confirmed maxOutputMemory values via %s descriptor",
      (engineId) => {
        const descriptor = registry
          .getDefinition(engineId)
          .paramDescriptors.find((item) => item.key === "maxOutputMemory");

        expect(descriptor?.parseConfirmed).toBeTypeOf("function");
        expect(descriptor?.parseConfirmed?.(1)).toBe(1);
        expect(
          descriptor?.parseConfirmed?.(DEFAULT_MAX_OUTPUT_MEMORY_BYTES)
        ).toBe(DEFAULT_MAX_OUTPUT_MEMORY_BYTES);
        expect(descriptor?.parseConfirmed?.(1.5)).toBe(1.5);
        for (const invalidValue of [
          0,
          -1,
          Number.NaN,
          Number.POSITIVE_INFINITY,
          "1024",
          null,
          undefined,
        ]) {
          expect(descriptor?.parseConfirmed?.(invalidValue)).toBeUndefined();
        }
      }
    );

    it("omits maxOutputMemory descriptor from mock", () => {
      const mockDefinition = registry.getDefinition("mock");
      expect(
        mockDefinition.paramDescriptors.some(
          (descriptor) => descriptor.key === "maxOutputMemory"
        )
      ).toBe(false);
    });

    it("validates confirmed maxTimers and maxFetchResponseBytes via QuickJS descriptors", () => {
      const quickjsDefinition = registry.getDefinition("quickjs");
      const timersDescriptor = quickjsDefinition.paramDescriptors.find(
        (descriptor) => descriptor.key === "maxTimers"
      );
      const fetchResponseDescriptor = quickjsDefinition.paramDescriptors.find(
        (descriptor) => descriptor.key === "maxFetchResponseBytes"
      );

      expect(timersDescriptor?.parseConfirmed).toBeTypeOf("function");
      expect(fetchResponseDescriptor?.parseConfirmed).toBeTypeOf("function");
      expect(timersDescriptor?.parseConfirmed?.(DEFAULT_MAX_TIMERS)).toBe(
        DEFAULT_MAX_TIMERS
      );
      expect(
        fetchResponseDescriptor?.parseConfirmed?.(
          DEFAULT_MAX_FETCH_RESPONSE_BYTES
        )
      ).toBe(DEFAULT_MAX_FETCH_RESPONSE_BYTES);
      expect(timersDescriptor?.parseConfirmed?.(1)).toBe(1);
      expect(fetchResponseDescriptor?.parseConfirmed?.(1)).toBe(1);

      for (const invalidValue of [
        1024.5,
        0,
        -5,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        "100",
        null,
        undefined,
      ]) {
        expect(
          timersDescriptor?.parseConfirmed?.(invalidValue)
        ).toBeUndefined();
        expect(
          fetchResponseDescriptor?.parseConfirmed?.(invalidValue)
        ).toBeUndefined();
      }
    });
  });
});
