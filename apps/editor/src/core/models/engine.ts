import { EngineOrchestrator } from "@glyphide/orchestrator";
import { DEFAULT_MAX_OUTPUT_MEMORY_BYTES } from "@glyphide/rpc-protocol/constants";
import type {
  EngineCapabilities,
  EngineInitResult,
  EngineOutputPayload,
} from "@glyphide/rpc-protocol/types";
import type { Accessor, SourceAccessor } from "solid-js";
import {
  action,
  affects,
  createEffect,
  createMemo,
  createOptimistic,
  createRoot,
  createSignal,
  onCleanup,
  onFlush,
  refresh,
  resolve,
} from "solid-js";
import { startPerfSpan } from "../../helpers/perf-marks.ts";
import type {
  EngineEntry,
  EngineId,
  EngineInitParamsRecord,
  EngineParamDescriptor,
  EngineRegistry,
} from "../engine/types.ts";
import type { OutputModel } from "./output.ts";
import type { WorkspaceSession } from "./session.ts";
import type { SettingsModel } from "./settings.ts";

/**
 * Resolved execution engine instance with its active worker orchestrator,
 * capabilities, and confirmed initialization parameters.
 *
 * @public
 */
export interface InitializedEngine {
  capabilities: EngineCapabilities;
  engineId: EngineId;
  initParams: EngineInitParamsRecord;
  language: string;
  orchestrator: EngineOrchestrator;
}

interface EngineConfigOverride {
  engineId: EngineId;
  language: string;
  patch: Record<string, unknown>;
}

/** Dependencies injected into the engine model. */
export interface EngineModelDeps {
  output: OutputModel;
  registry: EngineRegistry;
  session: WorkspaceSession;
  settings: SettingsModel;
}

/**
 * Central engine orchestration model.
 * Manages declarative worker/WASM initialization, execution,
 * cancellation, and stdout/stderr reporting.
 */
export interface EngineModel {
  /** Reactive accessor for the engine capabilities. */
  activeCapabilities: Accessor<EngineCapabilities | null>;
  /** Reactive accessor for the currently selected engine ID. */
  activeEngineId: Accessor<EngineId>;
  /** Reactive accessor for the confirmed init params. */
  activeInitParams: Accessor<EngineInitParamsRecord | null>;
  /** Reactive accessor for the active language. */
  activeLanguage: Accessor<string>;
  /** Disposes the engine reactive root and terminates any active worker. */
  dispose: () => void;
  /**
   * Declarative async computation for the active initialized engine.
   * Resolves to `null` when initialization is blocked by the trust gate.
   */
  engine: SourceAccessor<InitializedEngine | null>;
  /** Executes the current buffer content in the active engine. */
  executeCode: () => Promise<void>;
  /**
   * Held transaction marker for code execution.
   * Probe with `isPending(() => model.executionState())` to track in-flight runs.
   */
  executionState: Accessor<number>;
  /** Forcefully interrupts the running execution. */
  interruptExecution: () => Promise<void>;
  /** Indicates whether engine initialization is blocked by the trust gate. */
  isBlocked: Accessor<boolean>;
  /** Indicates if the buffer was modified while an execution is in progress. */
  isDirty: Accessor<boolean>;
  /** Optimistic indicator of whether code execution is currently running. */
  isRunning: Accessor<boolean>;
  /** Retries initialization for the current entry via `refresh(engine)`. */
  retryInit: () => Promise<void>;
  /** Selects an engine entry in the workspace session. */
  selectEngineEntry: (entry: EngineEntry) => void;
  /** Updates the engine config and re-initializes declaratively. */
  updateEngineConfig: (patch: Record<string, unknown>) => Promise<void>;
}

function formatErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function getOwnRecordValue(
  record: Readonly<Record<string, unknown>>,
  key: string
): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function resolveConfirmedParamValue(
  resultValue: unknown,
  fallbackValue: unknown,
  parseConfirmed: (value: unknown) => unknown
): unknown {
  const parsedResult = parseConfirmed(resultValue);
  if (parsedResult !== undefined) {
    return parsedResult;
  }
  return parseConfirmed(fallbackValue);
}

function buildConfirmedInitParams(
  params: EngineInitParamsRecord,
  result: EngineInitResult,
  paramDescriptors: readonly EngineParamDescriptor[]
): EngineInitParamsRecord {
  const resultRecord = result as unknown as Record<string, unknown>;
  const confirmedInitParams: EngineInitParamsRecord = {
    ...params,
    timeout: result.timeout,
  };

  for (const descriptor of paramDescriptors) {
    if (!descriptor.parseConfirmed) {
      continue;
    }
    const confirmedValue = resolveConfirmedParamValue(
      getOwnRecordValue(resultRecord, descriptor.key),
      getOwnRecordValue(params, descriptor.key),
      descriptor.parseConfirmed
    );
    if (confirmedValue === undefined) {
      delete confirmedInitParams[descriptor.key];
    } else {
      confirmedInitParams[descriptor.key] = confirmedValue;
    }
  }

  return confirmedInitParams;
}

function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal
): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(
      new DOMException("Execution interrupted", "AbortError")
    );
  }
  return new Promise<T>((resolvePromise, rejectPromise) => {
    const handleAbort = () => {
      rejectPromise(new DOMException("Execution interrupted", "AbortError"));
    };
    signal.addEventListener("abort", handleAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", handleAbort);
        resolvePromise(value);
      },
      (error) => {
        signal.removeEventListener("abort", handleAbort);
        rejectPromise(error);
      }
    );
  });
}

function waitForUiSettle(signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }
  if (
    typeof document === "undefined" ||
    document.visibilityState === "hidden" ||
    typeof requestAnimationFrame !== "function"
  ) {
    return new Promise<void>((resolveTimer) => {
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        resolveTimer();
      };
      const timer = setTimeout(finish, 0);
      signal.addEventListener("abort", finish, { once: true });
    });
  }
  return new Promise<void>((resolveSettle) => {
    let isSettled = false;
    let frameId = 0;
    let postPaintTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (isSettled) {
        return;
      }
      isSettled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      signal.removeEventListener("abort", finish);
      if (postPaintTimer !== undefined) {
        clearTimeout(postPaintTimer);
      }
      if (frameId !== 0 && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(frameId);
      }
      resolveSettle();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        finish();
      }
    };
    // Fall back immediately if the tab moves to the background before rAF fires.
    document.addEventListener("visibilitychange", handleVisibilityChange);
    signal.addEventListener("abort", finish, { once: true });
    frameId = requestAnimationFrame(() => {
      frameId = requestAnimationFrame(() => {
        frameId = 0;
        postPaintTimer = setTimeout(finish, 0);
      });
    });
  });
}

/** Creates an `EngineModel` wired to the given dependencies. */
export function createEngineModel(deps: EngineModelDeps): EngineModel {
  return createRoot((disposeRoot) => {
    const [executionState, setExecutionState] = createSignal<number>(0);
    const [isRunning, setIsRunning] = createOptimistic<boolean>(false);
    const [executedCode, setExecutedCode] = createOptimistic<string | null>(
      null
    );
    const isBlocked: Accessor<boolean> = deps.session.isTrustRequired;
    const isDirty = createMemo(
      () =>
        isRunning() &&
        executedCode() !== null &&
        deps.session.code() !== executedCode()
    );
    const [configOverrides, setConfigOverrides] =
      createSignal<EngineConfigOverride | null>(null);
    const [initAttempt, setInitAttempt] = createSignal<number>(0);
    let activeExecutionAbort: AbortController | null = null;

    function handleOutput(payload: EngineOutputPayload): void {
      deps.output.appendEntry(payload.type, payload.data);
    }

    async function initializeWorker(
      selectedEngineId: EngineId,
      selectedLanguage: string,
      params: EngineInitParamsRecord,
      paramDescriptors: readonly EngineParamDescriptor[],
      signal: AbortSignal,
      registerOrchestrator: (orc: EngineOrchestrator | null) => void
    ): Promise<InitializedEngine | null> {
      let localOrchestrator: EngineOrchestrator | null = null;
      try {
        // Yield past initial paint and CodeMirror post-mount frames so worker creation
        // does not contend with LCP or language-switch UI updates, and superseded switches cancel cleanly.
        await waitForUiSettle(signal);
        if (signal.aborted) {
          return null;
        }

        const endLoadFactory = startPerfSpan("glyphide:engine:load-factory");
        let factory: Awaited<ReturnType<EngineRegistry["loadFactory"]>>;
        try {
          factory = await deps.registry.loadFactory(selectedEngineId);
        } finally {
          endLoadFactory();
        }
        if (signal.aborted) {
          return null;
        }

        localOrchestrator = new EngineOrchestrator({
          createWorker: factory,
          events: {
            onOutput: handleOutput,
            onOutputBatch: deps.output.appendBatch,
          },
        });
        registerOrchestrator(localOrchestrator);

        const endInit = startPerfSpan("glyphide:engine:init");
        let result: Awaited<ReturnType<EngineOrchestrator["init"]>>;
        try {
          result = await localOrchestrator.init(params);
        } finally {
          endInit();
        }
        if (signal.aborted) {
          localOrchestrator.terminate();
          registerOrchestrator(null);
          return null;
        }

        return {
          capabilities: {
            id: result.id,
            isInterruptible: result.isInterruptible,
            isStateful: result.isStateful,
            supportedLanguages: result.supportedLanguages,
          },
          engineId: selectedEngineId,
          initParams: buildConfirmedInitParams(
            params,
            result,
            paramDescriptors
          ),
          language: selectedLanguage,
          orchestrator: localOrchestrator,
        };
      } catch (error) {
        localOrchestrator?.terminate();
        registerOrchestrator(null);
        if (signal.aborted) {
          return null;
        }
        throw error;
      }
    }

    const engineInitInput = createMemo(() => {
      if (isBlocked()) {
        return null;
      }

      const selectedEngineId = deps.session.activeEngineId();
      const selectedLanguage = deps.session.activeLanguage();
      const overrides = configOverrides();
      const hasMatchingOverrides =
        overrides !== null &&
        overrides.engineId === selectedEngineId &&
        overrides.language === selectedLanguage;

      return {
        hasMatchingOverrides,
        overridePatch: hasMatchingOverrides ? overrides.patch : undefined,
        selectedEngineId,
        selectedLanguage,
      };
    });

    const engine = createMemo<InitializedEngine | null>(
      (): InitializedEngine | null | Promise<InitializedEngine | null> => {
        const input = engineInitInput();
        if (!input) {
          return null;
        }

        const initAbort = new AbortController();
        let localOrchestrator: EngineOrchestrator | null = null;

        onCleanup(() => {
          initAbort.abort();
          localOrchestrator?.terminate();
          localOrchestrator = null;
        });

        const engineDef = deps.registry.getDefinition(input.selectedEngineId);
        const params: EngineInitParamsRecord = {
          language: input.selectedLanguage,
          ...engineDef.defaultInitParams,
          ...input.overridePatch,
        };

        return initializeWorker(
          input.selectedEngineId,
          input.selectedLanguage,
          params,
          engineDef.paramDescriptors,
          initAbort.signal,
          (orc) => {
            localOrchestrator = orc;
          }
        );
      }
    );

    createEffect(
      () => {
        initAttempt();
        const input = engineInitInput();
        return input
          ? { hasMatchingOverrides: input.hasMatchingOverrides }
          : null;
      },
      (status) => {
        if (!status) {
          return;
        }
        deps.output.appendEntry(
          "system",
          status.hasMatchingOverrides
            ? "Applying new configuration…"
            : "Initializing engine…"
        );
      }
    );

    // Keep the async engine memo observed across its lifetime so workers stay alive
    // even when no UI subscriber is mounted, while reporting ready/failed status
    // after initialization start logs and letting <Errored> catch failures.
    createEffect(() => engine(), {
      effect: (resolvedEngine) => {
        if (resolvedEngine) {
          const confirmedMaxOutputMemory =
            resolvedEngine.initParams.maxOutputMemory;
          deps.output.setMaxMemoryBytes(
            typeof confirmedMaxOutputMemory === "number" &&
              Number.isFinite(confirmedMaxOutputMemory) &&
              confirmedMaxOutputMemory > 0
              ? confirmedMaxOutputMemory
              : DEFAULT_MAX_OUTPUT_MEMORY_BYTES
          );
          deps.output.appendEntry("system", "Engine ready.");
        }
      },
      error: (error) => {
        deps.output.appendEntry(
          "error",
          `Engine initialization failed: ${formatErrorMessage(error)}`
        );
      },
    });

    // Abort any active execution when the trust gate locks.
    createEffect(
      () => isBlocked(),
      (blocked) => {
        if (blocked) {
          activeExecutionAbort?.abort();
        }
      }
    );

    function selectEngineEntry(entry: EngineEntry): void {
      if (
        entry.engineId === deps.session.activeEngineId() &&
        entry.language === deps.session.activeLanguage()
      ) {
        return;
      }

      activeExecutionAbort?.abort();
      deps.output.clearEntries();
      deps.session.selectEngine(entry.engineId, entry.language);
    }

    function updateEngineConfig(patch: Record<string, unknown>): Promise<void> {
      const engineId = deps.session.activeEngineId();
      const language = deps.session.activeLanguage();
      setConfigOverrides((prev) => ({
        engineId,
        language,
        patch:
          prev && prev.engineId === engineId && prev.language === language
            ? { ...prev.patch, ...patch }
            : { ...patch },
      }));
      return Promise.resolve();
    }

    async function retryInit(): Promise<void> {
      if (isBlocked()) {
        return;
      }
      affects(engine);
      setInitAttempt((attempt) => attempt + 1);
      try {
        await refresh(engine);
      } catch {
        // Errors stay surfaced through the `engine` memo to <Errored> boundaries.
      }
    }

    async function resolveActiveEngine(
      reportFailure: boolean
    ): Promise<InitializedEngine | null> {
      try {
        return await resolve(() => engine());
      } catch {
        if (reportFailure) {
          deps.output.appendEntry(
            "error",
            "Cannot run code: Engine initialization failed. Please retry."
          );
        }
        return null;
      }
    }

    function* runInEngine(code: string, signal: AbortSignal) {
      const activeEngine = (yield raceWithAbort(
        resolveActiveEngine(true),
        signal
      )) as InitializedEngine | null;

      if (!activeEngine || signal.aborted) {
        return;
      }

      const endReset = startPerfSpan("glyphide:engine:reset");
      try {
        yield activeEngine.orchestrator.reset({ signal });
      } finally {
        endReset();
      }
      if (signal.aborted) {
        return;
      }

      const endRun = startPerfSpan("glyphide:engine:run");
      try {
        yield activeEngine.orchestrator.run(code, { signal });
      } finally {
        endRun();
      }
    }

    const executeCode = action(function* () {
      const code = deps.session.code();
      if (!code.trim() || isBlocked() || isRunning()) {
        return;
      }

      if (deps.settings.settings.isClearOnRunEnabled) {
        // Defer clear past the current flush so output stays live during execution.
        onFlush(() => deps.output.clearEntries());
      }

      const abortController = new AbortController();
      activeExecutionAbort = abortController;

      setExecutionState((state) => state + 1);
      setIsRunning(true);
      setExecutedCode(code);

      try {
        yield* runInEngine(code, abortController.signal);
      } catch (error) {
        if (!abortController.signal.aborted) {
          deps.output.appendEntry("error", formatErrorMessage(error));
        }
      } finally {
        if (activeExecutionAbort === abortController) {
          activeExecutionAbort = null;
        }
      }
    });

    async function interruptExecution(): Promise<void> {
      if (!isRunning()) {
        return;
      }

      activeExecutionAbort?.abort();

      const activeEngine = await resolveActiveEngine(false);
      if (!activeEngine) {
        return;
      }

      try {
        await activeEngine.orchestrator.interrupt();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        deps.output.appendEntry("error", `Interrupt failed: ${message}`);
      }
    }

    function dispose(): void {
      activeExecutionAbort?.abort();
      disposeRoot();
    }

    return {
      activeCapabilities: () => engine()?.capabilities ?? null,
      activeEngineId: deps.session.activeEngineId,
      activeInitParams: () => engine()?.initParams ?? null,
      activeLanguage: deps.session.activeLanguage,
      dispose,
      engine,
      executeCode,
      executionState,
      interruptExecution,
      isBlocked,
      isDirty,
      isRunning,
      retryInit,
      selectEngineEntry,
      updateEngineConfig,
    };
  });
}
