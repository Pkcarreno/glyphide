import {
  DEFAULT_MAX_FETCH_RESPONSE_BYTES,
  DEFAULT_MAX_TIMERS,
} from "@glyphide/quickjs-engine/types";
import {
  DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
  EngineMethod,
} from "@glyphide/rpc-protocol/constants";
import {
  encodeOutputBatch,
  OutputEncoding,
} from "@glyphide/rpc-protocol/output-batch";
import type { CanonicalState } from "@glyphide/url-migration/types";
import { waitFor } from "@solidjs/testing-library";
import { createEffect, createRoot, flush, isPending, resolve } from "solid-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_OUTPUT_MEMORY_PARAM_DESCRIPTOR } from "../engine/param-descriptors.ts";
import { createEngineRegistry } from "../engine/registry.ts";
import type { EngineDefinition } from "../engine/types.ts";
import type { PersistencePort } from "../ports/persistence.ts";
import type { UrlPersistencePort } from "../ports/url-persistence.ts";
import { createEngineModel as baseCreateEngineModel } from "./engine.ts";
import { createOutputModel } from "./output.ts";
import type { WorkspaceSession } from "./session.ts";
import { createWorkspaceSession as baseCreateWorkspaceSession } from "./session.ts";
import { createSettingsModel } from "./settings.ts";

const MUTATING_METHODS = new Set([
  "executeCode",
  "grantTrust",
  "interruptExecution",
  "loadFile",
  "markTrustRequired",
  "reset",
  "retryInit",
  "selectEngine",
  "selectEngineEntry",
  "setCode",
  "setCursorPosition",
  "setProjectName",
  "setShareableState",
  "updateEngineConfig",
]);

function withFlush<T extends object>(target: T): T {
  return new Proxy(target, {
    get(t, prop, receiver) {
      const val = Reflect.get(t, prop, receiver);
      if (typeof val === "function" && MUTATING_METHODS.has(String(prop))) {
        return (...args: unknown[]) => {
          const res = val.apply(t, args);
          flush();
          return res;
        };
      }
      return val;
    },
  });
}

function createEngineModel(deps: Parameters<typeof baseCreateEngineModel>[0]) {
  return withFlush(baseCreateEngineModel(deps));
}

function createWorkspaceSession(
  deps: Parameters<typeof baseCreateWorkspaceSession>[0]
) {
  return withFlush(baseCreateWorkspaceSession(deps));
}

function createDeferred<T>() {
  let resolvePromise!: (value: T) => void;
  let rejectPromise!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolvePromise = res;
    rejectPromise = rej;
  });
  return { promise, reject: rejectPromise, resolve: resolvePromise };
}

function createMockPersistence(): PersistencePort {
  const data = new Map();
  return {
    get: (key) => data.get(key) ?? null,
    remove: (key) => data.delete(key),
    set: (key, val) => data.set(key, val),
  };
}

function createMockUrlPersistence(
  state: CanonicalState | null = null
): UrlPersistencePort & {
  clearCalls: number;
  saveCalls: CanonicalState[];
} {
  let current: CanonicalState | null = state;
  const saveCalls: CanonicalState[] = [];
  let clearCalls = 0;
  return {
    clear: vi.fn(() => {
      clearCalls += 1;
      current = null;
    }),
    clearCalls,
    load: vi.fn(() => current),
    save: vi.fn((next: CanonicalState) => {
      current = next;
      saveCalls.push(next);
      return { isShareable: true };
    }),
    saveCalls,
  };
}

function createMockWorker(onTerminate?: () => void): Worker {
  const worker = {
    onmessage: null as ((msg: unknown) => void) | null,
    postMessage(msg: Record<string, unknown>) {
      setTimeout(() => {
        const onMessage = worker.onmessage;
        if (!onMessage) {
          return;
        }

        if (msg.method === EngineMethod.Init) {
          const params = (msg.params ?? {}) as Record<string, unknown>;
          onMessage({
            data: {
              id: msg.id,
              jsonrpc: "2.0",
              result: {
                id: "test",
                isInterruptible: true,
                isStateful: true,
                supportedLanguages: ["javascript"],
                timeout:
                  typeof params.timeout === "number" ? params.timeout : 30_000,
              },
            },
          });
        } else if (msg.method === EngineMethod.Run) {
          const params = msg.params as Record<string, unknown>;
          onMessage({
            data: {
              jsonrpc: "2.0",
              method: EngineMethod.Output,
              params: { data: params.code, type: "print" },
            },
          });
          onMessage({
            data: {
              id: msg.id,
              jsonrpc: "2.0",
              result: { executed: true },
            },
          });
        } else if (
          msg.method === EngineMethod.Interrupt ||
          msg.method === EngineMethod.Reset
        ) {
          onMessage({
            data: {
              id: msg.id,
              jsonrpc: "2.0",
              result: { interrupted: true, reset: true },
            },
          });
        }
      }, 10);
    },
    terminate() {
      onTerminate?.();
    },
  };
  return worker as unknown as Worker;
}

function createTestRegistry(): ReturnType<typeof createEngineRegistry> {
  return {
    engines: [],
    getDefinition: (id) => {
      if (id !== "quickjs" && id !== "mock" && id !== "micropython") {
        throw new Error(`Unknown engine: "${id}"`);
      }
      return {
        defaultInitParams: { timeout: 30_000 },
        fileExtensions: [".js"],
        id,
        label: "Test Engine",
        paramDescriptors: [],
        supportedLanguages: ["javascript", "typescript", "python"],
      } as unknown as ReturnType<
        ReturnType<typeof createEngineRegistry>["getDefinition"]
      >;
    },
    loadFactory: async () => () => createMockWorker(),
    resolveByExtension: () => null,
    supportedExtensions: [".js"],
  };
}

const sleep = (ms: number) =>
  new Promise((resolveFn) => setTimeout(resolveFn, ms));

describe("EngineModel (Declarative Async Lifecycle)", () => {
  let session: WorkspaceSession;
  let output: ReturnType<typeof createOutputModel>;
  let settings: ReturnType<typeof createSettingsModel>;
  let registry: ReturnType<typeof createEngineRegistry>;
  let urlPersistence: ReturnType<typeof createMockUrlPersistence>;

  beforeEach(() => {
    urlPersistence = createMockUrlPersistence();
    registry = createTestRegistry();
    session = createWorkspaceSession({
      engineRegistry: registry,
      isDefaultCodeEnabled: () => false,
      urlPersistence,
    });
    output = createOutputModel();
    settings = createSettingsModel(createMockPersistence());
    settings.updateSettings({ isClearOnRunEnabled: false });
  });

  it("initializes workers and populates capabilities as an async computation", async () => {
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });

    expect(model.activeEngineId()).toBe("quickjs");
    expect(model.activeLanguage()).toBe("javascript");

    const activeEngine = await resolve(() => model.engine());
    expect(activeEngine).not.toBeNull();
    expect(activeEngine?.engineId).toBe("quickjs");
    expect(activeEngine?.language).toBe("javascript");
    expect(model.activeCapabilities()?.id).toBe("test");
    expect(model.activeInitParams()?.timeout).toBe(30_000);

    model.dispose();
  });

  it("holds the current engine state during switches until the target worker confirms readiness", async () => {
    const micropythonDeferred = createDeferred<() => Worker>();
    const terminatedEngines: string[] = [];

    const stagedRegistry: ReturnType<typeof createEngineRegistry> = {
      ...registry,
      loadFactory: (id) => {
        if (id === "micropython") {
          return micropythonDeferred.promise;
        }
        return Promise.resolve(() =>
          createMockWorker(() => terminatedEngines.push(id))
        );
      },
    };

    const model = createEngineModel({
      output,
      registry: stagedRegistry,
      session,
      settings,
    });

    const initialEngine = await resolve(() => model.engine());
    expect(initialEngine?.engineId).toBe("quickjs");

    let observedPending = false;
    let heldEngineId: string | undefined;
    const stopObserve = createRoot((dispose) => {
      createEffect(
        () => ({
          engine: model.engine(),
          pending: isPending(() => model.engine()),
        }),
        ({ engine, pending }) => {
          observedPending = pending;
          heldEngineId = engine?.engineId;
        }
      );
      return dispose;
    });
    flush();

    expect(observedPending).toBe(false);
    expect(heldEngineId).toBe("quickjs");

    // Switch to MicroPython while factory loading is still pending
    model.selectEngineEntry({
      engineId: "micropython",
      label: "",
      language: "python",
    });

    // Previous QuickJS engine remains committed and NOT terminated while MicroPython loads
    expect(observedPending).toBe(true);
    expect(heldEngineId).toBe("quickjs");
    expect(terminatedEngines).toEqual([]);

    // Resolve MicroPython worker factory
    micropythonDeferred.resolve(() =>
      createMockWorker(() => terminatedEngines.push("micropython"))
    );

    const switchedEngine = await resolve(() => model.engine());
    flush();

    expect(switchedEngine?.engineId).toBe("micropython");
    expect(switchedEngine?.language).toBe("python");
    expect(observedPending).toBe(false);
    expect(heldEngineId).toBe("micropython");
    expect(terminatedEngines).toEqual(["quickjs"]);

    stopObserve();
    model.dispose();
    expect(terminatedEngines).toEqual(["quickjs", "micropython"]);
  });

  it("cancels and cleans up an in-flight worker when superseded before readiness", async () => {
    const slowMicropython = createDeferred<() => Worker>();
    const terminatedEngines: string[] = [];

    const stagedRegistry: ReturnType<typeof createEngineRegistry> = {
      ...registry,
      loadFactory: (id) => {
        if (id === "micropython") {
          return slowMicropython.promise;
        }
        return Promise.resolve(() =>
          createMockWorker(() => terminatedEngines.push(id))
        );
      },
    };

    const model = createEngineModel({
      output,
      registry: stagedRegistry,
      session,
      settings,
    });

    await resolve(() => model.engine());

    model.selectEngineEntry({
      engineId: "micropython",
      label: "",
      language: "python",
    });
    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "plaintext",
    });

    const mockEngine = await resolve(() => model.engine());
    expect(mockEngine?.engineId).toBe("mock");

    // Even if slow MicroPython resolves later, it must clean up and never take over
    slowMicropython.resolve(() =>
      createMockWorker(() => terminatedEngines.push("micropython-late"))
    );
    await sleep(30);

    expect(model.engine()?.engineId).toBe("mock");
    expect(terminatedEngines).toContain("quickjs");

    model.dispose();
  });

  it("cancels pending initialization before calling loadFactory when disposed synchronously", async () => {
    const factorySpy = vi.spyOn(registry, "loadFactory");
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });

    model.dispose();
    await sleep(80);

    expect(factorySpy).not.toHaveBeenCalled();
  });

  it("cancels pending initialization before calling loadFactory when superseded before paint", async () => {
    const factorySpy = vi.spyOn(registry, "loadFactory");
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });

    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "plaintext",
    });

    const activeEngine = await resolve(() => model.engine());
    expect(activeEngine?.engineId).toBe("mock");
    expect(factorySpy).toHaveBeenCalledTimes(1);
    expect(factorySpy).toHaveBeenCalledWith("mock");

    model.dispose();
  });

  it("initializes cleanly when document visibilityState is hidden", async () => {
    const visibilitySpy = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    try {
      const model = createEngineModel({
        output,
        registry,
        session,
        settings,
      });

      const activeEngine = await resolve(() => model.engine());
      expect(activeEngine?.engineId).toBe("quickjs");

      model.dispose();
    } finally {
      visibilitySpy.mockRestore();
    }
  });

  it("executes code using mock engine and captures output", async () => {
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });
    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "javascript",
    });
    await resolve(() => model.engine());
    session.setCode("test code");

    await model.executeCode();
    await sleep(50);

    expect(model.isRunning()).toBe(false);
    const entries = output.entries();
    expect(
      entries.some((e) => e.type === "print" && e.data === "test code")
    ).toBe(true);

    model.dispose();
  });

  it("interrupts running execution", async () => {
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });
    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "javascript",
    });
    await resolve(() => model.engine());

    session.setCode("test");
    const execPromise = model.executeCode();
    await model.interruptExecution();
    await execPromise;
    expect(model.isRunning()).toBe(false);

    model.dispose();
  });

  it("reads engine and language from session initialized from urlState", () => {
    urlPersistence.save({
      code: "",
      engine: "mock",
      language: "typescript",
      name: "",
    });
    const urlSession = createWorkspaceSession({
      engineRegistry: registry,
      isDefaultCodeEnabled: () => false,
      urlPersistence,
    });
    const model = createEngineModel({
      output,
      registry,
      session: urlSession,
      settings,
    });
    expect(model.activeEngineId()).toBe("mock");
    expect(model.activeLanguage()).toBe("typescript");

    model.dispose();
  });

  it("falls back to quickjs if urlState contains an unknown engine", () => {
    urlPersistence.save({
      code: "",
      engine: "unknown-engine",
      language: "python",
      name: "",
    });
    const fallbackSession = createWorkspaceSession({
      engineRegistry: registry,
      isDefaultCodeEnabled: () => false,
      urlPersistence,
    });
    const model = createEngineModel({
      output,
      registry,
      session: fallbackSession,
      settings,
    });
    expect(model.activeEngineId()).toBe("quickjs");
    expect(model.activeLanguage()).toBe("javascript");

    model.dispose();
  });

  it("surfaces initialization failure and recovers via refresh in retryInit", async () => {
    let shouldFail: boolean;
    shouldFail = true;
    const mutableRegistry = {
      ...registry,
      loadFactory: () =>
        shouldFail
          ? Promise.reject(new Error("Factory failed"))
          : registry.loadFactory("mock"),
    };
    const model = createEngineModel({
      output,
      registry: mutableRegistry,
      session,
      settings,
    });

    await expect(resolve(() => model.engine())).rejects.toThrow(
      "Factory failed"
    );

    await waitFor(() => {
      const entries = output.entries();
      expect(entries.at(-1)?.data).toContain("Factory failed");
    });

    shouldFail = false;
    await model.retryInit();

    const recovered = await resolve(() => model.engine());
    expect(recovered).toMatchObject({ engineId: "quickjs" });
    expect(model.activeCapabilities()?.id).toBe("test");

    model.dispose();
  });

  it("clears output on run if setting is enabled", async () => {
    settings.updateSettings({ isClearOnRunEnabled: true });
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });
    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "javascript",
    });
    await resolve(() => model.engine());

    output.appendEntry("system", "old logs");
    expect(output.entries().length).toBeGreaterThan(0);

    session.setCode("test");
    await model.executeCode();

    expect(output.entries().some((e) => e.data === "old logs")).toBe(false);

    model.dispose();
  });

  it("updates isDirty state only if modified while running", async () => {
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });

    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "javascript",
    });
    await resolve(() => model.engine());

    expect(model.isDirty()).toBe(false);

    session.setCode("new code");
    expect(model.isDirty()).toBe(false);

    const execPromise = model.executeCode();

    const waitForRunning = async (): Promise<void> => {
      if (model.isRunning()) {
        return;
      }
      await sleep(2);
      await waitForRunning();
    };
    await waitForRunning();

    session.setCode("modified while running");
    expect(model.isDirty()).toBe(true);

    session.setCode("new code");
    expect(model.isDirty()).toBe(false);

    session.setCode("modified again");
    expect(model.isDirty()).toBe(true);

    await execPromise;
    await sleep(20);

    expect(model.isDirty()).toBe(false);

    model.dispose();
  });

  it("clears output when switching to a different engine", async () => {
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });
    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "javascript",
    });
    await resolve(() => model.engine());

    output.appendEntry("log", "previous engine log");
    expect(output.entries().length).toBeGreaterThan(0);

    model.selectEngineEntry({
      engineId: "quickjs",
      label: "",
      language: "javascript",
    });

    expect(output.entries().some((e) => e.data === "previous engine log")).toBe(
      false
    );

    model.dispose();
  });

  it("does not clear output when re-selecting the same engine and language", async () => {
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });
    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "javascript",
    });
    await resolve(() => model.engine());

    output.appendEntry("log", "important log");
    await waitFor(() => {
      expect(output.entries().some((e) => e.data === "important log")).toBe(
        true
      );
    });

    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "javascript",
    });

    expect(output.entries().some((e) => e.data === "important log")).toBe(true);

    model.dispose();
  });

  it("clears output on engine switch regardless of isClearOnRunEnabled", async () => {
    expect(settings.settings.isClearOnRunEnabled).toBe(false);

    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });
    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "javascript",
    });
    await resolve(() => model.engine());

    output.appendEntry("log", "pre-switch log");

    model.selectEngineEntry({
      engineId: "micropython",
      label: "",
      language: "python",
    });

    expect(output.entries().some((e) => e.data === "pre-switch log")).toBe(
      false
    );

    model.dispose();
  });

  it("updates engine config declaratively and re-initializes with patched params", async () => {
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });

    const initial = await resolve(() => model.engine());
    expect(initial?.initParams.timeout).toBe(30_000);

    await model.updateEngineConfig({ timeout: 5000 });
    const updated = await resolve(() => model.engine());
    expect(updated?.initParams.timeout).toBe(5000);
    expect(updated?.orchestrator).not.toBe(initial?.orchestrator);

    model.dispose();
  });

  it("emits initialization and reconfiguration system messages outside engine memo evaluation", async () => {
    const appendSpy = vi.spyOn(output, "appendEntry");
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });

    // Memo evaluation during model creation must stay pure (no synchronous appendEntry).
    expect(appendSpy).not.toHaveBeenCalled();

    flush();
    expect(appendSpy).toHaveBeenCalledWith("system", "Initializing engine…");

    await resolve(() => model.engine());
    await waitFor(() => {
      const systemMessages = output
        .entries()
        .filter((entry) => entry.type === "system")
        .map((entry) => entry.data);
      expect(systemMessages).toEqual(["Initializing engine…", "Engine ready."]);
    });

    await model.updateEngineConfig({ timeout: 5000 });
    await resolve(() => model.engine());

    await model.updateEngineConfig({ timeout: 8000 });
    await resolve(() => model.engine());

    await waitFor(() => {
      const configLogs = output
        .entries()
        .filter(
          (entry) =>
            entry.type === "system" &&
            entry.data === "Applying new configuration…"
        );
      expect(configLogs).toHaveLength(2);
    });

    await model.retryInit();
    await resolve(() => model.engine());

    await waitFor(() => {
      const configLogs = output
        .entries()
        .filter(
          (entry) =>
            entry.type === "system" &&
            entry.data === "Applying new configuration…"
        );
      expect(configLogs).toHaveLength(3);
    });

    model.dispose();
  });

  it("does not emit initialization log while blocked by trust gate until trust is granted", async () => {
    const appendSpy = vi.spyOn(output, "appendEntry");
    session.markTrustRequired();

    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });
    flush();

    expect(appendSpy).not.toHaveBeenCalled();

    session.grantTrust();
    flush();

    expect(appendSpy).toHaveBeenCalledWith("system", "Initializing engine…");
    await resolve(() => model.engine());

    model.dispose();
  });
});

describe("EngineModel URL conditional persistence (delegated to WorkspaceSession)", () => {
  let session: WorkspaceSession;
  let output: ReturnType<typeof createOutputModel>;
  let settings: ReturnType<typeof createSettingsModel>;
  let registry: ReturnType<typeof createEngineRegistry>;
  let urlPersistence: ReturnType<typeof createMockUrlPersistence>;

  beforeEach(() => {
    urlPersistence = createMockUrlPersistence();
    registry = createTestRegistry();
    session = createWorkspaceSession({
      engineRegistry: registry,
      isDefaultCodeEnabled: () => false,
      urlPersistence,
    });
    output = createOutputModel();
    settings = createSettingsModel(createMockPersistence());
    settings.updateSettings({ isClearOnRunEnabled: false });
  });

  it("clearing code removes engine from URL", () => {
    session.setCode("hello");
    session.flushUrlPersistence();
    expect(urlPersistence.load()?.engine).toBe("quickjs");

    session.setCode("");
    session.flushUrlPersistence();
    expect(urlPersistence.load()).toBeNull();
    expect(urlPersistence.clear).toHaveBeenCalled();
  });

  it("clearing code with no engine in URL leaves URL without engine", () => {
    expect(urlPersistence.load()).toBeNull();
    session.setCode("");
    session.flushUrlPersistence();
    expect(urlPersistence.load()).toBeNull();
  });

  it("typing code with no engine in URL writes the active engine", () => {
    expect(urlPersistence.load()).toBeNull();
    session.setCode("code");
    session.flushUrlPersistence();
    expect(urlPersistence.load()?.engine).toBe("quickjs");
  });

  it("selectEngineEntry with non-empty code writes engine to URL", () => {
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });
    session.setCode("hello world");

    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "javascript",
    });

    expect(urlPersistence.load()?.engine).toBe("mock");
    model.dispose();
  });

  it("selectEngineEntry with empty code skips URL write", () => {
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });
    const saveCallsBefore = urlPersistence.saveCalls.length;

    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "javascript",
    });

    expect(model.activeEngineId()).toBe("mock");
    expect(urlPersistence.saveCalls.length).toBe(saveCallsBefore);
    model.dispose();
  });
});

describe("EngineModel trust gate contract", () => {
  let session: WorkspaceSession;
  let output: ReturnType<typeof createOutputModel>;
  let settings: ReturnType<typeof createSettingsModel>;
  let registry: ReturnType<typeof createEngineRegistry>;
  let urlPersistence: ReturnType<typeof createMockUrlPersistence>;

  beforeEach(() => {
    urlPersistence = createMockUrlPersistence();
    registry = createTestRegistry();
    session = createWorkspaceSession({
      engineRegistry: registry,
      isDefaultCodeEnabled: () => false,
      urlPersistence,
    });
    output = createOutputModel();
    settings = createSettingsModel(createMockPersistence());
    settings.updateSettings({ isClearOnRunEnabled: false });
  });

  it("does not spawn a worker when trust is required at startup", async () => {
    const urlSession = createWorkspaceSession({
      engineRegistry: registry,
      isDefaultCodeEnabled: () => false,
      urlPersistence: createMockUrlPersistence({
        code: "console.log(1)",
        engine: "mock",
        language: "javascript",
        name: "",
      }),
    });
    const factorySpy = vi.spyOn(registry, "loadFactory");

    const model = createEngineModel({
      output,
      registry,
      session: urlSession,
      settings,
    });

    expect(model.isBlocked()).toBe(true);
    expect(await resolve(() => model.engine())).toBeNull();
    expect(factorySpy).not.toHaveBeenCalled();

    model.dispose();
  });

  it("resolves to null when session requires trust and initializes when trust is granted", async () => {
    const factorySpy = vi.spyOn(registry, "loadFactory");
    session.markTrustRequired();
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });

    expect(model.isBlocked()).toBe(true);
    expect(await resolve(() => model.engine())).toBeNull();
    expect(factorySpy).not.toHaveBeenCalled();

    session.grantTrust();
    expect(model.isBlocked()).toBe(false);

    const initialized = await resolve(() => model.engine());
    expect(initialized?.engineId).toBe("quickjs");
    expect(factorySpy).toHaveBeenCalledWith("quickjs");

    model.dispose();
  });

  it("same-entry selectEngineEntry is a no-op when ready (no worker restart)", async () => {
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });
    const initial = await resolve(() => model.engine());
    expect(initial?.engineId).toBe("quickjs");

    const factorySpy = vi.spyOn(registry, "loadFactory");
    model.selectEngineEntry({
      engineId: "quickjs",
      label: "",
      language: "javascript",
    });
    expect(factorySpy).not.toHaveBeenCalled();
    expect(await resolve(() => model.engine())).toBe(initial);

    model.dispose();
  });

  it("executeCode initializes selected engine after session engine changes", async () => {
    const factorySpy = vi.spyOn(registry, "loadFactory");
    const model = createEngineModel({
      output,
      registry,
      session,
      settings,
    });

    await resolve(() => model.engine());
    expect(factorySpy).toHaveBeenCalledWith("quickjs");

    session.selectEngine("mock", "javascript");
    session.setCode("print('switched')");
    await model.executeCode();

    expect(factorySpy).toHaveBeenCalledWith("mock");
    expect(model.engine()?.engineId).toBe("mock");

    model.dispose();
  });
});

describe("EngineModel transactional execution and optimistic state", () => {
  let session: WorkspaceSession;
  let output: ReturnType<typeof createOutputModel>;
  let settings: ReturnType<typeof createSettingsModel>;
  let registry: ReturnType<typeof createEngineRegistry>;

  beforeEach(() => {
    registry = createTestRegistry();
    session = createWorkspaceSession({
      engineRegistry: registry,
      isDefaultCodeEnabled: () => false,
      urlPersistence: createMockUrlPersistence(),
    });
    output = createOutputModel();
    settings = createSettingsModel(createMockPersistence());
    settings.updateSettings({ isClearOnRunEnabled: false });
  });

  it("updates isRunning and executionState pending state optimistically and settles on success", async () => {
    const runDeferred = createDeferred<{ executed: boolean }>();
    const deferredRegistry: ReturnType<typeof createEngineRegistry> = {
      ...registry,
      loadFactory: async () => () => {
        const worker = {
          onmessage: null as ((msg: unknown) => void) | null,
          postMessage(msg: Record<string, unknown>) {
            const onMessage = worker.onmessage;
            if (!onMessage) {
              return;
            }
            if (msg.method === EngineMethod.Init) {
              setTimeout(() => {
                onMessage({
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
                });
              }, 0);
            } else if (msg.method === EngineMethod.Reset) {
              setTimeout(() => {
                onMessage({
                  data: { id: msg.id, jsonrpc: "2.0", result: { reset: true } },
                });
              }, 0);
            } else if (msg.method === EngineMethod.Run) {
              runDeferred.promise.then((res) => {
                onMessage({
                  data: { id: msg.id, jsonrpc: "2.0", result: res },
                });
              });
            }
          },
          terminate: vi.fn(),
        };
        return worker as unknown as Worker;
      },
    };

    const model = createEngineModel({
      output,
      registry: deferredRegistry,
      session,
      settings,
    });
    await resolve(() => model.engine());
    session.setCode("1 + 1");

    expect(model.isRunning()).toBe(false);
    expect(isPending(() => model.executionState())).toBe(false);

    const execPromise = model.executeCode();

    expect(model.isRunning()).toBe(true);
    expect(isPending(() => model.executionState())).toBe(true);

    runDeferred.resolve({ executed: true });
    await execPromise;
    flush();

    expect(model.isRunning()).toBe(false);
    expect(isPending(() => model.executionState())).toBe(false);

    model.dispose();
  });

  it("reverts optimistic isRunning cleanly on execution error", async () => {
    const failingRegistry: ReturnType<typeof createEngineRegistry> = {
      ...registry,
      loadFactory: async () => () => {
        const worker = {
          onmessage: null as ((msg: unknown) => void) | null,
          postMessage(msg: Record<string, unknown>) {
            const onMessage = worker.onmessage;
            if (!onMessage) {
              return;
            }
            setTimeout(() => {
              if (msg.method === EngineMethod.Init) {
                onMessage({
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
                });
              } else if (msg.method === EngineMethod.Reset) {
                onMessage({
                  data: { id: msg.id, jsonrpc: "2.0", result: { reset: true } },
                });
              } else if (msg.method === EngineMethod.Run) {
                onMessage({
                  data: {
                    error: { code: -32_000, message: "ReferenceError: boom" },
                    id: msg.id,
                    jsonrpc: "2.0",
                  },
                });
              }
            }, 5);
          },
          terminate: vi.fn(),
        };
        return worker as unknown as Worker;
      },
    };

    const model = createEngineModel({
      output,
      registry: failingRegistry,
      session,
      settings,
    });
    await resolve(() => model.engine());
    session.setCode("boom()");

    const execPromise = model.executeCode();
    expect(model.isRunning()).toBe(true);
    expect(isPending(() => model.executionState())).toBe(true);

    await execPromise;
    flush();

    expect(model.isRunning()).toBe(false);
    expect(isPending(() => model.executionState())).toBe(false);
    await waitFor(() => {
      expect(
        output
          .entries()
          .some((e) => e.type === "error" && String(e.data).includes("boom"))
      ).toBe(true);
    });

    model.dispose();
  });

  it("terminates interrupted execution cleanly without dangling optimistic state", async () => {
    const neverResolves = createDeferred<unknown>();
    const hangingRegistry: ReturnType<typeof createEngineRegistry> = {
      ...registry,
      loadFactory: async () => () => {
        const worker = {
          onmessage: null as ((msg: unknown) => void) | null,
          postMessage(msg: Record<string, unknown>) {
            const onMessage = worker.onmessage;
            if (!onMessage) {
              return;
            }
            if (msg.method === EngineMethod.Init) {
              setTimeout(() => {
                onMessage({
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
                });
              }, 5);
            } else if (msg.method === EngineMethod.Reset) {
              setTimeout(() => {
                onMessage({
                  data: { id: msg.id, jsonrpc: "2.0", result: { reset: true } },
                });
              }, 5);
            } else if (msg.method === EngineMethod.Run) {
              neverResolves.promise.catch(() => undefined);
            }
          },
          terminate: vi.fn(),
        };
        return worker as unknown as Worker;
      },
    };

    const model = createEngineModel({
      output,
      registry: hangingRegistry,
      session,
      settings,
    });
    await resolve(() => model.engine());
    session.setCode("while (true) {}");

    const execPromise = model.executeCode();
    expect(model.isRunning()).toBe(true);
    expect(isPending(() => model.executionState())).toBe(true);

    await model.interruptExecution();
    await execPromise;
    flush();

    expect(model.isRunning()).toBe(false);
    expect(model.isDirty()).toBe(false);
    expect(isPending(() => model.executionState())).toBe(false);

    model.dispose();
  });

  it("ignores concurrent executeCode calls while execution is already running", async () => {
    const runDeferred = createDeferred<{ executed: boolean }>();
    let runPostCount = 0;
    const controlledRegistry: ReturnType<typeof createEngineRegistry> = {
      ...registry,
      loadFactory: async () => () => {
        const worker = {
          onmessage: null as ((msg: unknown) => void) | null,
          postMessage(msg: Record<string, unknown>) {
            const onMessage = worker.onmessage;
            if (!onMessage) {
              return;
            }
            if (msg.method === EngineMethod.Init) {
              setTimeout(() => {
                onMessage({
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
                });
              }, 0);
            } else if (msg.method === EngineMethod.Reset) {
              setTimeout(() => {
                onMessage({
                  data: { id: msg.id, jsonrpc: "2.0", result: { reset: true } },
                });
              }, 0);
            } else if (msg.method === EngineMethod.Run) {
              runPostCount += 1;
              runDeferred.promise.then((res) => {
                onMessage({
                  data: { id: msg.id, jsonrpc: "2.0", result: res },
                });
              });
            }
          },
          terminate: vi.fn(),
        };
        return worker as unknown as Worker;
      },
    };

    const model = createEngineModel({
      output,
      registry: controlledRegistry,
      session,
      settings,
    });
    await resolve(() => model.engine());
    session.setCode("console.log(1)");

    const firstExec = model.executeCode();
    const secondExec = model.executeCode();
    await secondExec;
    flush();

    expect(model.isRunning()).toBe(true);

    runDeferred.resolve({ executed: true });
    await firstExec;
    flush();

    expect(runPostCount).toBe(1);
    expect(model.isRunning()).toBe(false);

    model.dispose();
  });
});

describe("EngineModel binary output batch and memory budget sync", () => {
  let session: WorkspaceSession;
  let output: ReturnType<typeof createOutputModel>;
  let settings: ReturnType<typeof createSettingsModel>;
  let registry: ReturnType<typeof createEngineRegistry>;

  beforeEach(() => {
    registry = createTestRegistry();
    session = createWorkspaceSession({
      engineRegistry: registry,
      isDefaultCodeEnabled: () => false,
      urlPersistence: createMockUrlPersistence(),
    });
    output = createOutputModel();
    settings = createSettingsModel(createMockPersistence());
    settings.updateSettings({ isClearOnRunEnabled: false });
  });

  function createBatchAndBudgetRegistry(
    initHandler: (params: Record<string, unknown>) => Record<string, unknown>,
    runHandler?: (
      onMessage: (event: unknown) => void,
      request: Record<string, unknown>
    ) => void
  ): ReturnType<typeof createEngineRegistry> {
    return {
      ...registry,
      loadFactory: async () => () => {
        const worker = {
          onmessage: null as ((event: unknown) => void) | null,
          postMessage(request: Record<string, unknown>) {
            const onMessage = worker.onmessage;
            if (!onMessage) {
              return;
            }
            setTimeout(() => {
              if (request.method === EngineMethod.Init) {
                const params = (request.params ?? {}) as Record<
                  string,
                  unknown
                >;
                onMessage({
                  data: {
                    id: request.id,
                    jsonrpc: "2.0",
                    result: {
                      id: "test",
                      isInterruptible: true,
                      isStateful: true,
                      supportedLanguages: ["javascript"],
                      timeout:
                        typeof params.timeout === "number"
                          ? params.timeout
                          : 30_000,
                      ...initHandler(params),
                    },
                  },
                });
              } else if (request.method === EngineMethod.Reset) {
                onMessage({
                  data: {
                    id: request.id,
                    jsonrpc: "2.0",
                    result: { reset: true },
                  },
                });
              } else if (request.method === EngineMethod.Run) {
                runHandler?.(onMessage, request);
                onMessage({
                  data: {
                    id: request.id,
                    jsonrpc: "2.0",
                    result: { executed: true },
                  },
                });
              }
            }, 0);
          },
          terminate: vi.fn(),
        };
        return worker as unknown as Worker;
      },
    };
  }

  it("routes ENGINE.OUTPUT_BATCH directly to output.appendBatch", async () => {
    const appendBatchSpy = vi.spyOn(output, "appendBatch");
    const batchRegistry = createBatchAndBudgetRegistry(
      () => ({ maxOutputMemory: 32 * 1024 * 1024 }),
      (onMessage) => {
        const batch = encodeOutputBatch(
          [
            {
              encoding: OutputEncoding.PlainUtf8Text,
              text: "batched line",
              timestampMs: 500,
              type: "stdout",
            },
          ],
          500
        );
        onMessage({
          data: {
            jsonrpc: "2.0",
            method: EngineMethod.OutputBatch,
            params: batch,
          },
        });
      }
    );

    const model = createEngineModel({
      output,
      registry: batchRegistry,
      session,
      settings,
    });
    await resolve(() => model.engine());
    session.setCode("console.log('batch')");
    await model.executeCode();

    expect(appendBatchSpy).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(
        output
          .entries()
          .some(
            (entry) => entry.type === "stdout" && entry.data === "batched line"
          )
      ).toBe(true);
    });

    model.dispose();
  });

  it("syncs confirmed maxOutputMemory into output.setMaxMemoryBytes and evicts when shrunk", async () => {
    const budgetRegistry: ReturnType<typeof createEngineRegistry> = {
      ...createBatchAndBudgetRegistry((params) => ({
        maxOutputMemory:
          typeof params.maxOutputMemory === "number"
            ? params.maxOutputMemory
            : 4 * 1024 * 1024,
      })),
      getDefinition: (id) => ({
        ...registry.getDefinition(id),
        paramDescriptors: [MAX_OUTPUT_MEMORY_PARAM_DESCRIPTOR],
      }),
    };

    const model = createEngineModel({
      output,
      registry: budgetRegistry,
      session,
      settings,
    });

    await resolve(() => model.engine());
    flush();

    expect(model.activeInitParams()?.maxOutputMemory).toBe(4 * 1024 * 1024);
    expect(output.stats().maxMemoryBytes).toBe(4 * 1024 * 1024);

    output.appendEntry("log", "a".repeat(300 * 1024));
    output.appendEntry("log", "b".repeat(300 * 1024));
    await waitFor(() => {
      expect(output.rowCount()).toBeGreaterThanOrEqual(2);
    });

    await model.updateEngineConfig({ maxOutputMemory: 1024 });
    await resolve(() => model.engine());
    flush();

    expect(model.activeInitParams()?.maxOutputMemory).toBe(1024);
    expect(output.stats().maxMemoryBytes).toBe(1024);
    expect(output.stats().usedBytes).toBeLessThanOrEqual(1024);
    expect(output.stats().evictedEntries).toBeGreaterThan(0);

    model.dispose();
  });

  it("resets output.setMaxMemoryBytes to default when switching to an engine omitting maxOutputMemory", async () => {
    const realRegistry = createEngineRegistry();
    const mixedRegistry: ReturnType<typeof createEngineRegistry> = {
      ...createBatchAndBudgetRegistry((params) => {
        if (params.language === "javascript") {
          return { maxOutputMemory: 16 * 1024 * 1024 };
        }
        return {};
      }),
      getDefinition: realRegistry.getDefinition,
    };

    const model = createEngineModel({
      output,
      registry: mixedRegistry,
      session,
      settings,
    });

    await resolve(() => model.engine());
    flush();
    expect(output.stats().maxMemoryBytes).toBe(16 * 1024 * 1024);

    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "plaintext",
    });
    await resolve(() => model.engine());
    flush();

    expect(model.activeInitParams()?.maxOutputMemory).toBeUndefined();
    expect(output.stats().maxMemoryBytes).toBe(DEFAULT_MAX_OUTPUT_MEMORY_BYTES);

    model.dispose();
  });

  it("round-trips confirmed maxTimers and maxFetchResponseBytes across updates and resets on new model", async () => {
    const realRegistry = createEngineRegistry();
    const receivedInitParams: Record<string, unknown>[] = [];
    const quickjsLimitsRegistry: ReturnType<typeof createEngineRegistry> = {
      ...createBatchAndBudgetRegistry((params) => {
        receivedInitParams.push(params);
        if (params.language !== "javascript") {
          return {};
        }
        return {
          maxFetchResponseBytes: params.maxFetchResponseBytes,
          maxTimers: params.maxTimers,
        };
      }),
      getDefinition: realRegistry.getDefinition,
    };

    const model = createEngineModel({
      output,
      registry: quickjsLimitsRegistry,
      session,
      settings,
    });

    await resolve(() => model.engine());
    flush();

    expect(model.activeInitParams()?.maxTimers).toBe(DEFAULT_MAX_TIMERS);
    expect(model.activeInitParams()?.maxFetchResponseBytes).toBe(
      DEFAULT_MAX_FETCH_RESPONSE_BYTES
    );

    await model.updateEngineConfig({
      maxFetchResponseBytes: 8 * 1024 * 1024,
      maxTimers: 512,
    });
    await resolve(() => model.engine());
    flush();

    expect(model.activeInitParams()?.maxTimers).toBe(512);
    expect(model.activeInitParams()?.maxFetchResponseBytes).toBe(
      8 * 1024 * 1024
    );

    model.selectEngineEntry({
      engineId: "micropython",
      label: "",
      language: "python",
    });
    await resolve(() => model.engine());
    flush();

    expect(model.activeInitParams()?.maxTimers).toBeUndefined();
    expect(model.activeInitParams()?.maxFetchResponseBytes).toBeUndefined();

    model.dispose();

    // A fresh model instance simulates a page refresh and restores registry defaults.
    session.selectEngine("quickjs", "javascript");
    const refreshedModel = createEngineModel({
      output,
      registry: quickjsLimitsRegistry,
      session,
      settings,
    });
    await resolve(() => refreshedModel.engine());
    flush();

    expect(refreshedModel.activeInitParams()?.maxTimers).toBe(
      DEFAULT_MAX_TIMERS
    );
    expect(refreshedModel.activeInitParams()?.maxFetchResponseBytes).toBe(
      DEFAULT_MAX_FETCH_RESPONSE_BYTES
    );
    expect(receivedInitParams.at(-1)?.maxTimers).toBe(DEFAULT_MAX_TIMERS);
    expect(receivedInitParams.at(-1)?.maxFetchResponseBytes).toBe(
      DEFAULT_MAX_FETCH_RESPONSE_BYTES
    );

    refreshedModel.dispose();
  });

  it("ignores invalid maxTimers and maxFetchResponseBytes and prefers valid confirmed integers", async () => {
    const realRegistry = createEngineRegistry();
    let responseOverride: Record<string, unknown> = {
      maxFetchResponseBytes: 2 * 1024 * 1024,
      maxTimers: 256,
    };
    const confirmingRegistry: ReturnType<typeof createEngineRegistry> = {
      ...createBatchAndBudgetRegistry(() => responseOverride),
      getDefinition: realRegistry.getDefinition,
    };

    const model = createEngineModel({
      output,
      registry: confirmingRegistry,
      session,
      settings,
    });

    await resolve(() => model.engine());
    flush();

    expect(model.activeInitParams()?.maxTimers).toBe(256);
    expect(model.activeInitParams()?.maxFetchResponseBytes).toBe(
      2 * 1024 * 1024
    );

    responseOverride = {
      maxFetchResponseBytes: 1024.5,
      maxTimers: 0,
    };
    await model.updateEngineConfig({
      maxFetchResponseBytes: 12 * 1024 * 1024,
      maxTimers: 768,
    });
    await resolve(() => model.engine());
    flush();

    expect(model.activeInitParams()?.maxTimers).toBe(768);
    expect(model.activeInitParams()?.maxFetchResponseBytes).toBe(
      12 * 1024 * 1024
    );

    responseOverride = {
      maxFetchResponseBytes: Number.NaN,
      maxTimers: -5,
    };
    await model.updateEngineConfig({
      maxFetchResponseBytes: Number.NaN,
      maxTimers: 0,
    });
    await resolve(() => model.engine());
    flush();

    expect(model.activeInitParams()?.maxTimers).toBeUndefined();
    expect(model.activeInitParams()?.maxFetchResponseBytes).toBeUndefined();

    model.dispose();
  });

  it("does not leak QuickJS-only init result keys into MicroPython or Mock", async () => {
    const realRegistry = createEngineRegistry();
    const echoingRegistry: ReturnType<typeof createEngineRegistry> = {
      ...createBatchAndBudgetRegistry(() => ({
        maxFetchResponseBytes: 8 * 1024 * 1024,
        maxTimers: 512,
      })),
      getDefinition: realRegistry.getDefinition,
    };

    const model = createEngineModel({
      output,
      registry: echoingRegistry,
      session,
      settings,
    });

    model.selectEngineEntry({
      engineId: "micropython",
      label: "",
      language: "python",
    });
    await resolve(() => model.engine());
    flush();

    const micropythonParams = model.activeInitParams();
    expect(micropythonParams).not.toBeNull();
    expect(micropythonParams && "maxTimers" in micropythonParams).toBe(false);
    expect(
      micropythonParams && "maxFetchResponseBytes" in micropythonParams
    ).toBe(false);

    model.selectEngineEntry({
      engineId: "mock",
      label: "",
      language: "plaintext",
    });
    await resolve(() => model.engine());
    flush();

    const mockParams = model.activeInitParams();
    expect(mockParams).not.toBeNull();
    expect(mockParams && "maxTimers" in mockParams).toBe(false);
    expect(mockParams && "maxFetchResponseBytes" in mockParams).toBe(false);

    model.dispose();
  });

  it("validates arbitrary engine parameters through paramDescriptors parseConfirmed", async () => {
    let responseOverride: Record<string, unknown> = { customRetries: 3 };
    const customDefinition: EngineDefinition = {
      ...registry.getDefinition("quickjs"),
      paramDescriptors: [
        {
          isEditable: true,
          key: "customRetries",
          label: "Custom Retries",
          parseConfirmed: (value) =>
            typeof value === "number" &&
            Number.isInteger(value) &&
            value >= 1 &&
            value <= 5
              ? value
              : undefined,
        },
      ],
    };
    const customRegistry: ReturnType<typeof createEngineRegistry> = {
      ...createBatchAndBudgetRegistry(() => responseOverride),
      getDefinition: () => customDefinition,
    };

    const model = createEngineModel({
      output,
      registry: customRegistry,
      session,
      settings,
    });

    await resolve(() => model.engine());
    flush();
    expect(model.activeInitParams()?.customRetries).toBe(3);

    responseOverride = { customRetries: 99 };
    await model.updateEngineConfig({ customRetries: 4 });
    await resolve(() => model.engine());
    flush();
    expect(model.activeInitParams()?.customRetries).toBe(4);

    responseOverride = { customRetries: "invalid" };
    await model.updateEngineConfig({ customRetries: 0 });
    await resolve(() => model.engine());
    flush();
    const paramsAfterInvalid = model.activeInitParams();
    expect(paramsAfterInvalid).not.toBeNull();
    expect(paramsAfterInvalid && "customRetries" in paramsAfterInvalid).toBe(
      false
    );

    model.dispose();
  });
});
