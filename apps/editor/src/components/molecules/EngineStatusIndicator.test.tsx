import { cleanup, render, waitFor } from "@solidjs/testing-library";
import {
  action,
  affects,
  createMemo,
  createRoot,
  createSignal,
  flush,
  refresh,
} from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EngineStatusIndicator } from "./EngineStatusIndicator.tsx";

interface MockEngineEntry {
  engineId: string;
  language: string;
}

const [mockEngineId, setMockEngineId] = createSignal("quickjs");
const [mockIsRunning, setMockIsRunning] = createSignal(false);
const [mockIsDirty, setMockIsDirty] = createSignal(false);
const [mockIsBlocked, setMockIsBlocked] = createSignal(false);
const [mockRunState, setMockRunState] = createSignal(0);
const [mockExecutionState, setMockExecutionState] = createSignal(0);

let engineResolver:
  | ((
      entry: MockEngineEntry
    ) => MockEngineEntry | null | Promise<MockEngineEntry | null>)
  | null = null;
let disposeRoot: (() => void) | null = null;

function createEngineAccessor() {
  let memo!: ReturnType<typeof createMemo<MockEngineEntry | null>>;
  createRoot((dispose) => {
    disposeRoot = dispose;
    memo = createMemo<MockEngineEntry | null>(() => {
      const entry = {
        engineId: mockEngineId(),
        language: "javascript",
      };
      if (engineResolver) {
        return engineResolver(entry);
      }
      if (mockIsBlocked()) {
        return null;
      }
      return entry;
    });
  });
  return memo;
}

let currentEngineMemo = createEngineAccessor();

function createDeferred<T>() {
  let resolvePromise!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve;
  });
  return { promise, resolve: resolvePromise };
}

vi.mock("../../core/context.tsx", () => ({
  useEditor: () => ({
    commands: {
      runState: () => mockRunState(),
    },
    engine: {
      engine: currentEngineMemo,
      executionState: () => mockExecutionState(),
      isDirty: () => mockIsDirty(),
      isRunning: () => mockIsRunning(),
    },
  }),
}));

afterEach(() => {
  cleanup();
  disposeRoot?.();
  engineResolver = null;
  setMockEngineId("quickjs");
  setMockIsRunning(false);
  setMockIsDirty(false);
  setMockIsBlocked(false);
  setMockRunState(0);
  setMockExecutionState(0);
  flush();
  currentEngineMemo = createEngineAccessor();
});

describe("EngineStatusIndicator", () => {
  it("shows ready status without a spinner by default", () => {
    const { container, getByText } = render(() => <EngineStatusIndicator />);
    expect(getByText("ready")).toBeTruthy();
    expect(container.textContent).not.toContain("⠋");
  });

  it("shows initializing with a braille spinner while the initial engine resolves", async () => {
    const deferred = createDeferred<MockEngineEntry | null>();
    engineResolver = () => deferred.promise;
    currentEngineMemo = createEngineAccessor();

    const { container, getByText } = render(() => <EngineStatusIndicator />);
    expect(getByText("initializing")).toBeTruthy();
    expect(container.textContent).toContain("⠋");

    deferred.resolve({ engineId: "quickjs", language: "javascript" });

    await waitFor(() => {
      expect(getByText("ready")).toBeTruthy();
      expect(container.textContent).not.toContain("⠋");
    });
  });

  it("shows initializing with a braille spinner during a held engine switch", async () => {
    const switchDeferred = createDeferred<MockEngineEntry | null>();
    engineResolver = (entry) =>
      entry.engineId === "micropython" ? switchDeferred.promise : entry;
    currentEngineMemo = createEngineAccessor();

    const { container, getByText } = render(() => <EngineStatusIndicator />);
    expect(getByText("ready")).toBeTruthy();

    setMockEngineId("micropython");
    flush();

    expect(getByText("initializing")).toBeTruthy();
    expect(container.textContent).toContain("⠋");

    switchDeferred.resolve({ engineId: "micropython", language: "python" });

    await waitFor(() => {
      expect(getByText("ready")).toBeTruthy();
      expect(container.textContent).not.toContain("⠋");
    });
  });

  it("shows running with a braille spinner when isRunning or a run action is pending", async () => {
    setMockIsRunning(true);
    flush();
    const { container, getByText } = render(() => <EngineStatusIndicator />);
    expect(getByText("running")).toBeTruthy();
    expect(container.textContent).toContain("⠋");

    setMockIsRunning(false);
    flush();
    expect(getByText("ready")).toBeTruthy();
    expect(container.textContent).not.toContain("⠋");

    const deferred = createDeferred<void>();
    const runAction = action(function* () {
      setMockRunState((state) => state + 1);
      setMockExecutionState((state) => state + 1);
      yield deferred.promise;
    });

    const runPromise = runAction();
    flush();
    expect(getByText("running")).toBeTruthy();
    expect(container.textContent).toContain("⠋");

    deferred.resolve();
    await runPromise;
    flush();

    await waitFor(() => {
      expect(getByText("ready")).toBeTruthy();
      expect(container.textContent).not.toContain("⠋");
    });
  });

  it("shows blocked when the engine resolves to null", () => {
    setMockIsBlocked(true);
    flush();
    const { container, getByText } = render(() => <EngineStatusIndicator />);
    expect(getByText("blocked")).toBeTruthy();
    expect(container.textContent).not.toContain("⠋");
  });

  it("shows error without a spinner when engine initialization rejects", async () => {
    let shouldFail: boolean;
    shouldFail = true;
    engineResolver = (entry) =>
      shouldFail ? Promise.reject(new Error("WASM load failed")) : entry;
    currentEngineMemo = createEngineAccessor();

    const { container, getByText } = render(() => <EngineStatusIndicator />);

    await waitFor(() => {
      expect(getByText("error")).toBeTruthy();
    });
    expect(container.textContent).not.toContain("⠋");

    shouldFail = false;
    affects(currentEngineMemo);
    void refresh(currentEngineMemo).catch(() => undefined);

    await waitFor(() => {
      expect(getByText("ready")).toBeTruthy();
    });
  });

  it("renders the Execution Stale badge only when isDirty is true using design tokens", () => {
    const { getByText, queryByText } = render(() => <EngineStatusIndicator />);
    expect(queryByText("Execution Stale")).toBeNull();

    setMockIsDirty(true);
    flush();

    const badge = getByText("Execution Stale");
    expect(badge.className).toContain("bg-log-warn/20");
    expect(badge.className).toContain("text-log-warn");
    expect(badge.className).toContain("text-tooltip-shortcut");
    expect(badge.className).not.toContain("amber-500");
  });
});
