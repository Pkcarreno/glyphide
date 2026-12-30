import { computePosition } from "@floating-ui/dom";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@solidjs/testing-library";
import {
  action,
  affects,
  createMemo,
  createRoot,
  createSignal,
  flush,
  refresh,
} from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEditorCommands } from "../../core/commands.ts";
import { createEngineRegistry } from "../../core/engine/registry.ts";
import type { EngineModel } from "../../core/models/engine.ts";
import { createOutputModel } from "../../core/models/output.ts";
import type { SettingsModel } from "../../core/models/settings.ts";
import {
  useWorkspaceLayout,
  WorkspaceLayout,
} from "../templates/WorkspaceLayout.tsx";
import { MobileActionBar } from "./MobileActionBar.tsx";

vi.mock("@floating-ui/dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@floating-ui/dom")>();
  return {
    ...actual,
    computePosition: vi.fn(actual.computePosition),
  };
});

const VERSION_LABELS_REGEX = /Glyphide v/u;

interface MockEngineEntry {
  engineId: string;
  initParams: Record<string, unknown>;
  language: string;
}

const engineRegistry = createEngineRegistry();
const openOverlayMock = vi.fn();
const toggleOverlayMock = vi.fn();
const openShareMock = vi.fn();
const interruptExecutionMock = vi.fn();
const retryEngineInitMock = vi.fn();
const applyUpdateMock = vi.fn();
const runCodeSpy = vi.fn();

let runActionDeferred: {
  reject: (reason?: unknown) => void;
  resolve: () => void;
} | null = null;
let engineResolver:
  | ((
      entry: MockEngineEntry
    ) => MockEngineEntry | null | Promise<MockEngineEntry | null>)
  | null = null;
let disposeEngineRoot: (() => void) | null = null;

const [mockIsRunning, setMockIsRunning] = createSignal(false);
const [mockIsDirty, setMockIsDirty] = createSignal(false);
const [mockIsTrustRequired, setMockIsTrustRequired] = createSignal(false);
const [mockUpdateAvailable, setMockUpdateAvailable] = createSignal(false);
const [mockRunState, setMockRunState] = createSignal(0);
const [mockExecutionState, setMockExecutionState] = createSignal(0);
const [mockActiveEngineId, setMockActiveEngineId] = createSignal("quickjs");
const [mockActiveLanguage, setMockActiveLanguage] = createSignal("javascript");
const [mockActiveInitParams, setMockActiveInitParams] = createSignal<Record<
  string,
  unknown
> | null>(null);
const [mockDisplayName, setMockDisplayName] = createSignal("Untitled");
const [mockCursorPosition, setMockCursorPosition] = createSignal({
  column: 1,
  line: 1,
  selectionLength: 0,
  selectionLines: 0,
});
const [mockStatsOverride, setMockStatsOverride] = createSignal<{
  evictedEntries: number;
  maxMemoryBytes: number;
  retainedEntries: number;
  usedBytes: number;
} | null>(null);

const [mockCode, setMockCode] = createSignal("console.log('hi');");
let mockAutoRunEnabled = false;
let outputModel = createOutputModel();

const createEngineAccessor = () => {
  let memo!: ReturnType<typeof createMemo<MockEngineEntry | null>>;
  createRoot((dispose) => {
    disposeEngineRoot = dispose;
    memo = createMemo<MockEngineEntry | null>(() => {
      const engineId = mockActiveEngineId();
      const language = mockActiveLanguage();
      const entry: MockEngineEntry = {
        engineId,
        initParams: mockActiveInitParams() ?? {
          language,
          ...engineRegistry.getDefinition(engineId).defaultInitParams,
        },
        language,
      };
      if (engineResolver) {
        return engineResolver(entry);
      }
      if (mockIsTrustRequired()) {
        return null;
      }
      return entry;
    });
  });
  return memo;
};

let currentEngineMemo = createEngineAccessor();

const runActionImpl = action(function* () {
  runCodeSpy();
  if (mockIsTrustRequired()) {
    openOverlayMock("trust-required");
    return;
  }
  if (!runActionDeferred) {
    return;
  }
  setMockRunState((state) => state + 1);
  setMockExecutionState((state) => state + 1);
  const deferred = runActionDeferred;
  try {
    yield new Promise<void>((resolve, reject) => {
      deferred.resolve = resolve;
      deferred.reject = reject;
    });
  } catch {
    // Allow interrupt tests to settle cleanly.
  }
});

let commands = createTestCommands();

function createTestCommands() {
  const mockEngine = {
    executeCode: () => {
      outputModel.appendEntry("log", "auto-run output");
      return Promise.resolve();
    },
    isBlocked: () => mockIsTrustRequired(),
    isRunning: () => mockIsRunning(),
    retryInit: () => {
      retryEngineInitMock();
      affects(currentEngineMemo);
      return refresh(currentEngineMemo).catch(() => undefined);
    },
  } as unknown as EngineModel;

  const mockSettings = {
    settings: {
      autoRunDelay: 200,
      get isAutoRunEnabled() {
        return mockAutoRunEnabled;
      },
    },
  } as unknown as SettingsModel;

  const realCommands = createEditorCommands({
    engine: mockEngine,
    fileIo: {
      readFile: vi.fn(),
      readFileFromFile: vi.fn(),
      writeFile: vi.fn(),
    },
    output: outputModel,
    overlays: {
      close: vi.fn(),
      closeAll: vi.fn(),
      hasActiveOverlays: () => false,
      isOpen: () => false,
      open: openOverlayMock,
      toggle: toggleOverlayMock,
    },
    session: {
      activeEngineId: () => mockActiveEngineId(),
      activeLanguage: () => mockActiveLanguage(),
      code: mockCode,
      flushUrlPersistence: vi.fn(),
      isTrustRequired: mockIsTrustRequired,
      setCode: (content: string) => setMockCode(content),
    } as unknown as Parameters<typeof createEditorCommands>[0]["session"],
    settings: mockSettings,
  });

  return {
    ...realCommands,
    interruptExecution: interruptExecutionMock,
    openShare: openShareMock,
    retryEngineInit: () => {
      if (mockIsTrustRequired()) {
        openOverlayMock("trust-required");
        return;
      }
      retryEngineInitMock();
      affects(currentEngineMemo);
      refresh(currentEngineMemo).catch(() => undefined);
    },
    runCode: () => runActionImpl(),
    runState: () => mockRunState(),
  };
}

vi.mock("../../core/pwa-registration.tsx", () => ({
  usePwaUpdate: () => ({
    applyUpdate: applyUpdateMock,
    updateAvailable: () => mockUpdateAvailable(),
  }),
}));

vi.mock("../../core/context.tsx", () => ({
  useEditor: () => ({
    commands,
    engine: {
      activeEngineId: () => mockActiveEngineId(),
      activeInitParams: () => currentEngineMemo()?.initParams ?? null,
      activeLanguage: () => mockActiveLanguage(),
      engine: currentEngineMemo,
      executionState: () => mockExecutionState(),
      isBlocked: () => mockIsTrustRequired(),
      isDirty: () => mockIsDirty(),
      isRunning: () => mockIsRunning(),
    },
    engineRegistry,
    output: {
      clearEntries: () => outputModel.clearEntries(),
      getGeneration: () => outputModel.getGeneration(),
      getRowId: (index: number) => outputModel.getRowId(index),
      getRowRepeatCount: (index: number) =>
        outputModel.getRowRepeatCount(index),
      getRowTypeCode: (index: number) => outputModel.getRowTypeCode(index),
      rowCount: () => outputModel.rowCount(),
      stats: () => mockStatsOverride() ?? outputModel.stats(),
      version: () => outputModel.version(),
    },
    overlays: {
      open: openOverlayMock,
      toggle: toggleOverlayMock,
    },
    session: {
      cursorPosition: () => mockCursorPosition(),
      displayName: () => mockDisplayName(),
      isTrustRequired: () => mockIsTrustRequired(),
    },
  }),
}));

function renderMobileBar(options?: {
  onUpdateBuffer?: (code: string) => void;
}) {
  let activePaneValue: (() => "editor" | "console") | undefined;
  let setActivePaneFn: ((pane: "editor" | "console") => void) | undefined;

  function LayoutProbe() {
    const layout = useWorkspaceLayout();
    activePaneValue = layout.activePane;
    setActivePaneFn = layout.setActivePane;
    return (
      <button
        onClick={() => options?.onUpdateBuffer?.("const next = 1;")}
        type="button"
      >
        Trigger auto-run edit
      </button>
    );
  }

  const rendered = render(() => (
    <WorkspaceLayout.Root>
      <WorkspaceLayout.Main>
        <WorkspaceLayout.Editor>
          <div>Editor content</div>
        </WorkspaceLayout.Editor>
        <WorkspaceLayout.Console>
          <div>Console content</div>
        </WorkspaceLayout.Console>
      </WorkspaceLayout.Main>
      <WorkspaceLayout.MobileBar>
        <LayoutProbe />
        <MobileActionBar />
      </WorkspaceLayout.MobileBar>
    </WorkspaceLayout.Root>
  ));

  return {
    ...rendered,
    getActivePane: () => {
      if (!activePaneValue) {
        throw new Error("LayoutProbe did not mount");
      }
      return activePaneValue();
    },
    setActivePane: (pane: "editor" | "console") => {
      if (!setActivePaneFn) {
        throw new Error("LayoutProbe did not mount");
      }
      setActivePaneFn(pane);
    },
  };
}

let pendingRafs: FrameRequestCallback[] = [];
const originalRaf = globalThis.requestAnimationFrame;
const originalCancelRaf = globalThis.cancelAnimationFrame;

function flushAnimationFrames() {
  const callbacks = pendingRafs;
  pendingRafs = [];
  for (const callback of callbacks) {
    callback(performance.now());
  }
  flush();
}

function appendOutputAndFlush(type: string, data: unknown) {
  outputModel.appendEntry(type, data);
  flushAnimationFrames();
}

describe("MobileActionBar", () => {
  beforeEach(() => {
    pendingRafs = [];
    globalThis.requestAnimationFrame = (callback) => {
      pendingRafs.push(callback);
      return pendingRafs.length;
    };
    globalThis.cancelAnimationFrame = () => undefined;

    outputModel.dispose();
    outputModel = createOutputModel();
    commands.dispose();

    openOverlayMock.mockClear();
    toggleOverlayMock.mockClear();
    openShareMock.mockClear();
    interruptExecutionMock.mockClear();
    retryEngineInitMock.mockClear();
    applyUpdateMock.mockClear();
    runCodeSpy.mockClear();
    vi.mocked(computePosition).mockClear();

    runActionDeferred = null;
    engineResolver = null;
    mockAutoRunEnabled = false;
    setMockIsRunning(false);
    setMockIsDirty(false);
    setMockIsTrustRequired(false);
    setMockUpdateAvailable(false);
    setMockRunState(0);
    setMockExecutionState(0);
    setMockActiveEngineId("quickjs");
    setMockActiveLanguage("javascript");
    setMockActiveInitParams(null);
    setMockDisplayName("Untitled");
    setMockCursorPosition({
      column: 1,
      line: 1,
      selectionLength: 0,
      selectionLines: 0,
    });
    setMockStatsOverride(null);
    setMockCode("console.log('hi');");
    currentEngineMemo = createEngineAccessor();
    commands = createTestCommands();
    flush();
  });

  afterEach(() => {
    cleanup();
    commands.dispose();
    outputModel.dispose();
    disposeEngineRoot?.();
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
    vi.useRealTimers();
  });

  it("renders a detached Bit-Perfect Noir floating capsule above the bottom safe area with 44px touch targets", () => {
    const { getByRole } = renderMobileBar();
    const nav = getByRole("navigation", { name: "Workspace actions" });
    const navClasses = nav.className.split(" ");
    const capsule = nav.firstElementChild as HTMLElement;
    const capsuleClasses = capsule.className.split(" ");

    expect(navClasses).toContain("fixed");
    expect(navClasses).toContain(
      "right-[calc(env(safe-area-inset-right,0px)+0.75rem)]"
    );
    expect(navClasses).toContain(
      "bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)]"
    );
    expect(navClasses).toContain(
      "left-[calc(env(safe-area-inset-left,0px)+0.75rem)]"
    );
    expect(navClasses).not.toContain("inset-x-3");
    expect(navClasses).toContain("z-30");
    expect(capsuleClasses).toContain("bg-surface");
    expect(capsuleClasses).toContain("ring-1");
    expect(capsuleClasses).toContain("ring-on-surface/10");
    expect(capsuleClasses).not.toContain("border");
    expect(capsuleClasses).not.toContain("border-outline");
    expect(capsuleClasses).toContain("relative");
    expect(capsuleClasses).toContain("z-10");
    expect(capsuleClasses).toContain("rounded-xl");
    expect(capsuleClasses.some((cls) => cls.startsWith("shadow"))).toBe(false);

    const controls = [
      ...within(capsule).getAllByRole("button"),
      ...within(capsule).getAllByRole("tab"),
    ];
    for (const control of controls) {
      expect(control.className.split(" ")).toContain("min-h-11");
    }
  });

  it("switches activePane between Code and Output via a two-tab switcher with sliding indicator", () => {
    const { container, getActivePane, getByRole } = renderMobileBar();

    expect(container.querySelector("fieldset")).toBeNull();
    const tablist = getByRole("tablist", { name: "Workspace pane" });
    const codeTab = within(tablist).getByRole("tab", { name: "Code" });
    const outputTab = within(tablist).getByRole("tab", { name: "Output" });
    const indicator = tablist.querySelector(
      "[data-pane-indicator]"
    ) as HTMLElement;

    expect(codeTab.className.split(" ")).toContain("min-h-11");
    expect(outputTab.className.split(" ")).toContain("min-h-11");
    expect(getActivePane()).toBe("editor");
    expect(codeTab.getAttribute("aria-selected")).toBe("true");
    expect(codeTab.getAttribute("tabindex")).toBe("0");
    expect(outputTab.getAttribute("aria-selected")).toBe("false");
    expect(outputTab.getAttribute("tabindex")).toBe("-1");
    expect(indicator.getAttribute("data-pane-indicator")).toBe("editor");
    expect(indicator.className.split(" ")).toContain("translate-x-0");
    expect(indicator.className.split(" ")).not.toContain("translate-x-full");

    fireEvent.click(outputTab);
    flush();

    expect(getActivePane()).toBe("console");
    expect(codeTab.getAttribute("aria-selected")).toBe("false");
    expect(codeTab.getAttribute("tabindex")).toBe("-1");
    expect(outputTab.getAttribute("aria-selected")).toBe("true");
    expect(outputTab.getAttribute("tabindex")).toBe("0");
    expect(indicator.getAttribute("data-pane-indicator")).toBe("console");
    expect(indicator.className.split(" ")).toContain("translate-x-full");

    // Clicking the active tab again is idempotent.
    fireEvent.click(outputTab);
    flush();
    expect(getActivePane()).toBe("console");

    fireEvent.click(codeTab);
    flush();

    expect(getActivePane()).toBe("editor");
    expect(codeTab.getAttribute("aria-selected")).toBe("true");
    expect(outputTab.getAttribute("aria-selected")).toBe("false");
    expect(indicator.getAttribute("data-pane-indicator")).toBe("editor");
    expect(indicator.className.split(" ")).toContain("translate-x-0");
  });

  it("supports keyboard navigation across Code and Output tabs with ArrowLeft, ArrowRight, Home, and End", () => {
    const { getActivePane, getByRole } = renderMobileBar();
    const tablist = getByRole("tablist", { name: "Workspace pane" });
    const codeTab = within(tablist).getByRole("tab", { name: "Code" });
    const outputTab = within(tablist).getByRole("tab", { name: "Output" });

    codeTab.focus();
    fireEvent.keyDown(codeTab, { key: "ArrowRight" });
    flush();
    expect(getActivePane()).toBe("console");
    expect(outputTab.getAttribute("aria-selected")).toBe("true");
    expect(outputTab.getAttribute("tabindex")).toBe("0");
    expect(codeTab.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(outputTab);

    fireEvent.keyDown(outputTab, { key: "ArrowLeft" });
    flush();
    expect(getActivePane()).toBe("editor");
    expect(codeTab.getAttribute("aria-selected")).toBe("true");
    expect(codeTab.getAttribute("tabindex")).toBe("0");
    expect(outputTab.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(codeTab);

    fireEvent.keyDown(codeTab, { key: "End" });
    flush();
    expect(getActivePane()).toBe("console");
    expect(document.activeElement).toBe(outputTab);

    fireEvent.keyDown(outputTab, { key: "Home" });
    flush();
    expect(getActivePane()).toBe("editor");
    expect(document.activeElement).toBe(codeTab);
  });

  it("shows an Acid Lime unread dot on new output while in Code, elevates to error red on Error or Stderr, and clears on Output or clearEntries", () => {
    const { getByRole, setActivePane } = renderMobileBar();
    const codeTab = getByRole("tab", { name: "Code" });
    const outputTab = getByRole("tab", { name: "Output" });

    expect(outputTab.querySelector("[data-indicator]")).toBeNull();
    expect(codeTab.querySelector("[data-indicator]")).toBeNull();

    appendOutputAndFlush("log", "hello");
    const unreadDot = outputTab.querySelector("[data-indicator]");
    expect(unreadDot).not.toBeNull();
    expect(codeTab.querySelector("[data-indicator]")).toBeNull();
    expect(unreadDot?.getAttribute("data-indicator")).toBe("unread");
    expect(unreadDot?.className).toContain("bg-primary");
    expect(unreadDot?.className).toContain("absolute");
    expect(unreadDot?.className).toContain("starting:scale-85");
    expect(unreadDot?.className).toContain("starting:opacity-0");

    appendOutputAndFlush("error", "boom");
    const errorDot = outputTab.querySelector("[data-indicator]");
    expect(errorDot?.getAttribute("data-indicator")).toBe("error");
    expect(errorDot?.className).toContain("bg-error");

    appendOutputAndFlush("log", "after error");
    expect(
      outputTab
        .querySelector("[data-indicator]")
        ?.getAttribute("data-indicator")
    ).toBe("error");

    fireEvent.click(outputTab);
    flush();
    expect(outputTab.querySelector("[data-indicator]")).toBeNull();
    expect(codeTab.querySelector("[data-indicator]")).toBeNull();

    setActivePane("editor");
    flush();
    appendOutputAndFlush("stderr", "trace");
    expect(
      outputTab
        .querySelector("[data-indicator]")
        ?.getAttribute("data-indicator")
    ).toBe("error");

    outputModel.clearEntries();
    flush();
    expect(outputTab.querySelector("[data-indicator]")).toBeNull();
  });

  it("updates the unread indicator when duplicate tail rows fold and resets prior error on new generation", () => {
    const { getByRole, setActivePane } = renderMobileBar();
    const outputTab = getByRole("tab", { name: "Output" });

    appendOutputAndFlush("error", "repeat me");
    expect(
      outputTab
        .querySelector("[data-indicator]")
        ?.getAttribute("data-indicator")
    ).toBe("error");

    setActivePane("console");
    flush();
    setActivePane("editor");
    flush();
    expect(outputTab.querySelector("[data-indicator]")).toBeNull();

    appendOutputAndFlush("error", "repeat me");
    expect(
      outputTab
        .querySelector("[data-indicator]")
        ?.getAttribute("data-indicator")
    ).toBe("error");

    outputModel.clearEntries();
    flush();
    appendOutputAndFlush("log", "fresh run");
    expect(
      outputTab
        .querySelector("[data-indicator]")
        ?.getAttribute("data-indicator")
    ).toBe("unread");
  });

  it("resolves primary action button priority strictly: Trust > Retry > Stop > Run", async () => {
    // 1. Default ready state -> Acid Lime Run button.
    const { getByRole, queryByRole } = renderMobileBar();
    const runButton = getByRole("button", { name: "Run" });
    const runButtonClasses = runButton.className.split(" ");
    expect(runButtonClasses).toContain("bg-primary");
    expect(runButtonClasses).toContain("text-on-primary");
    expect(runButtonClasses).toContain("border-outline-variant");
    expect(runButtonClasses).not.toContain("border-outline");

    // 2. Running state -> Stop overrides Run.
    setMockIsRunning(true);
    flush();
    const stopButton = getByRole("button", { name: "Stop" });
    expect(queryByRole("button", { name: "Run" })).toBeNull();
    fireEvent.click(stopButton);
    expect(interruptExecutionMock).toHaveBeenCalledOnce();

    // 3. Engine error state -> Retry overrides Stop and Run.
    let shouldFail: boolean;
    shouldFail = true;
    cleanup();
    engineResolver = (entry) =>
      shouldFail ? Promise.reject(new Error("WASM load failed")) : entry;
    currentEngineMemo = createEngineAccessor();
    commands = createTestCommands();
    setMockIsRunning(true);
    flush();

    const errorView = renderMobileBar();
    await waitFor(() => {
      expect(errorView.getByRole("button", { name: "Retry" })).toBeTruthy();
    });
    expect(errorView.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(errorView.queryByRole("button", { name: "Run" })).toBeNull();

    // 4. Trust required -> Trust overrides Retry, Stop, and Run.
    setMockIsTrustRequired(true);
    flush();
    const trustButton = errorView.getByRole("button", { name: "Trust" });
    expect(errorView.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(errorView.queryByRole("button", { name: "Stop" })).toBeNull();
    fireEvent.click(trustButton);
    expect(openOverlayMock).toHaveBeenCalledWith("trust-required");

    // Clearing trust and retrying recovers back to Run.
    setMockIsTrustRequired(false);
    setMockIsRunning(false);
    shouldFail = false;
    flush();

    const retryButton = await errorView.findByRole("button", { name: "Retry" });
    fireEvent.click(retryButton);
    expect(retryEngineInitMock).toHaveBeenCalledOnce();

    await waitFor(() => {
      expect(errorView.getByRole("button", { name: "Run" })).toBeTruthy();
    });
  });

  it("shows Stop while run action is pending via isPending", async () => {
    runActionDeferred = {
      reject: () => undefined,
      resolve: () => undefined,
    };

    const { getByRole, queryByRole } = renderMobileBar();
    const runButton = getByRole("button", { name: "Run" });
    fireEvent.click(runButton);
    flush();

    expect(queryByRole("button", { name: "Run" })).toBeNull();
    expect(getByRole("button", { name: "Stop" })).toBeTruthy();

    runActionDeferred.resolve();
    await waitFor(() => {
      expect(getByRole("button", { name: "Run" })).toBeTruthy();
    });
  });

  it("switches to Output immediately on Run and keeps pane switching live while execution is in flight", async () => {
    runActionDeferred = {
      reject: () => undefined,
      resolve: () => undefined,
    };

    const { getActivePane, getByRole } = renderMobileBar();
    fireEvent.click(getByRole("button", { name: "Run" }));
    flush();

    await waitFor(() => {
      expect(getActivePane()).toBe("console");
    });
    expect(getByRole("button", { name: "Stop" })).toBeTruthy();

    fireEvent.click(getByRole("tab", { name: "Code" }));
    flush();
    expect(getActivePane()).toBe("editor");

    fireEvent.click(getByRole("tab", { name: "Output" }));
    flush();
    expect(getActivePane()).toBe("console");

    runActionDeferred.resolve();
    await waitFor(() => {
      expect(getByRole("button", { name: "Run" })).toBeTruthy();
    });
    expect(getActivePane()).toBe("console");
  });

  it("switches to Output on manual Run when trusted, and keeps Run on Code during initial engine loading", async () => {
    let resolveEngine!: (entry: MockEngineEntry | null) => void;
    engineResolver = () =>
      new Promise<MockEngineEntry | null>((resolve) => {
        resolveEngine = resolve;
      });
    currentEngineMemo = createEngineAccessor();
    commands = createTestCommands();

    const { getActivePane, getByRole } = renderMobileBar();
    const runButton = getByRole("button", { name: "Run" });
    expect(getActivePane()).toBe("editor");

    fireEvent.click(runButton);
    flush();

    expect(runCodeSpy).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(getActivePane()).toBe("console");
    });

    resolveEngine({
      engineId: "quickjs",
      initParams: {
        language: "javascript",
        ...engineRegistry.getDefinition("quickjs").defaultInitParams,
      },
      language: "javascript",
    });
  });

  it("never switches activePane on debounced Auto-Run and updates only the indicator dot", () => {
    vi.useFakeTimers();
    mockAutoRunEnabled = true;

    const { getActivePane, getByRole } = renderMobileBar({
      onUpdateBuffer: (code) => commands.updateBuffer(code),
    });
    const outputTab = getByRole("tab", { name: "Output" });

    expect(getActivePane()).toBe("editor");
    expect(outputTab.querySelector("[data-indicator]")).toBeNull();

    fireEvent.click(getByRole("button", { name: "Trigger auto-run edit" }));
    vi.advanceTimersByTime(250);
    flushAnimationFrames();

    expect(getActivePane()).toBe("editor");
    expect(
      outputTab
        .querySelector("[data-indicator]")
        ?.getAttribute("data-indicator")
    ).toBe("unread");
  });

  it("prioritizes Clear over Reload in Output when entries exist, and shows Reload in Code or empty Output", () => {
    setMockUpdateAvailable(true);
    const { getByRole, queryByRole, setActivePane } = renderMobileBar();

    // In Code with output and PWA update available -> Reload displays.
    appendOutputAndFlush("log", "line");
    const reloadInCode = getByRole("button", { name: "Reload app" });
    const reloadInCodeClasses = reloadInCode.className.split(" ");
    expect(reloadInCodeClasses).toContain("border-outline-variant");
    expect(reloadInCodeClasses).not.toContain("border-outline");
    expect(queryByRole("button", { name: "Clear output" })).toBeNull();
    fireEvent.click(reloadInCode);
    expect(applyUpdateMock).toHaveBeenCalledOnce();
    expect((reloadInCode as HTMLButtonElement).disabled).toBe(true);

    // Switching to Output with entries -> Clear overrides Reload.
    setActivePane("console");
    flush();
    const clearButton = getByRole("button", { name: "Clear output" });
    expect(queryByRole("button", { name: "Reload app" })).toBeNull();
    fireEvent.click(clearButton);
    flush();

    // Output is now empty and PWA update is ready -> Reload displays again.
    expect(queryByRole("button", { name: "Clear output" })).toBeNull();
    expect(getByRole("button", { name: "Reload app" })).toBeTruthy();

    // When only dropped entries exist in Output -> Clear displays.
    setMockStatsOverride({
      evictedEntries: 3,
      maxMemoryBytes: 64 * 1024 * 1024,
      retainedEntries: 0,
      usedBytes: 0,
    });
    flush();
    expect(getByRole("button", { name: "Clear output" })).toBeTruthy();
    expect(queryByRole("button", { name: "Reload app" })).toBeNull();
  });

  it("hides the contextual slot when no Clear or Reload action applies", () => {
    const { queryByRole, setActivePane } = renderMobileBar();

    expect(queryByRole("button", { name: "Clear output" })).toBeNull();
    expect(queryByRole("button", { name: "Reload app" })).toBeNull();

    setActivePane("console");
    flush();
    expect(queryByRole("button", { name: "Clear output" })).toBeNull();
    expect(queryByRole("button", { name: "Reload app" })).toBeNull();
  });

  it("renders an icon-only More trigger with a PWA dot and opens an upward dropdown containing all workspace actions", async () => {
    const { getByRole, queryByAltText } = renderMobileBar();
    const moreButton = getByRole("button", { name: "More" });

    expect(queryByAltText("Glyphide Logo")).toBeNull();
    expect(
      moreButton.querySelector('[data-indicator="pwa-update"]')
    ).toBeNull();

    setMockUpdateAvailable(true);
    flush();
    const pwaDot = moreButton.querySelector('[data-indicator="pwa-update"]');
    expect(pwaDot).not.toBeNull();
    expect(pwaDot?.className).toContain("bg-primary");

    fireEvent.click(moreButton);

    await waitFor(() => {
      expect(computePosition).toHaveBeenCalledWith(
        moreButton,
        expect.any(HTMLElement),
        expect.objectContaining({ placement: "top-end" })
      );
    });

    const menu = screen.getByRole("menu");
    const menuClasses = menu.className.split(" ");
    expect(menuClasses).toContain("ring-1");
    expect(menuClasses).toContain("ring-on-surface/10");
    expect(menuClasses).not.toContain("border-outline");
    expect(menuClasses).not.toContain("ring-0");
    expect(menuClasses).not.toContain("shadow-none");

    const items = within(menu).getAllByRole("menuitem");
    for (const item of items) {
      expect(item.className.split(" ")).toContain("min-h-11");
    }

    const findItem = (label: string) =>
      items.find((el) => el.textContent?.includes(label));

    expect(findItem("New Project")?.getAttribute("href")).toBe("/");
    expect(findItem("New Project")?.getAttribute("target")).toBe("_blank");
    expect(findItem("GitHub")?.getAttribute("href")).toBe(
      "https://github.com/pkcarreno/glyphide"
    );
    expect(within(menu).getByText(VERSION_LABELS_REGEX)).toBeTruthy();

    fireEvent.click(findItem("Rename Project") as HTMLElement);
    expect(openOverlayMock).toHaveBeenCalledWith("project-rename");

    fireEvent.click(moreButton);
    fireEvent.click(screen.getByRole("menuitem", { name: "Open File" }));
    expect(openOverlayMock).toHaveBeenCalledWith("load-file");

    fireEvent.click(moreButton);
    fireEvent.click(screen.getByRole("menuitem", { name: "Share" }));
    expect(openShareMock).toHaveBeenCalledOnce();

    fireEvent.click(moreButton);
    fireEvent.click(screen.getByRole("menuitem", { name: "Select Engine" }));
    expect(openOverlayMock).toHaveBeenCalledWith("engine-selector");

    fireEvent.click(moreButton);
    fireEvent.click(screen.getByRole("menuitem", { name: "Engine Settings" }));
    expect(openOverlayMock).toHaveBeenCalledWith("engine-settings");

    fireEvent.click(moreButton);
    fireEvent.click(screen.getByRole("menuitem", { name: "Settings" }));
    expect(toggleOverlayMock).toHaveBeenCalledWith("settings");

    fireEvent.click(moreButton);
    fireEvent.click(screen.getByRole("menuitem", { name: "Reload App" }));
    expect(applyUpdateMock).toHaveBeenCalledOnce();
  });

  it("omits Reload App from the More menu when no PWA update is available", () => {
    const { getByRole } = renderMobileBar();
    fireEvent.click(getByRole("button", { name: "More" }));

    expect(screen.queryByRole("menuitem", { name: "Reload App" })).toBeNull();
  });

  it("renders a narrower flat Bit-Perfect Noir context strip tucked beneath the upper capsule", () => {
    const { getByRole } = renderMobileBar();
    const nav = getByRole("navigation", { name: "Workspace actions" });
    const contextStrip = nav.children[1] as HTMLElement;
    const stripClasses = contextStrip.className.split(" ");

    expect(nav.children.length).toBe(2);
    expect(stripClasses).toContain("bg-surface-variant");
    expect(stripClasses).toContain("ring-1");
    expect(stripClasses).toContain("ring-on-surface/10");
    expect(stripClasses).not.toContain("border");
    expect(stripClasses).not.toContain("border-outline");
    expect(stripClasses).not.toContain("border-outline-variant");
    expect(stripClasses).toContain("rounded-b-xl");
    expect(stripClasses).toContain("w-11/12");
    expect(stripClasses).toContain("max-w-104");
    expect(stripClasses).toContain("-mt-px");
    expect(stripClasses.some((cls) => cls.startsWith("shadow"))).toBe(false);

    const toggleButton = within(contextStrip).getByRole("button", {
      name: "Expand session telemetry",
    });
    const toggleClasses = toggleButton.className.split(" ");
    expect(toggleButton.getAttribute("type")).toBe("button");
    expect(toggleButton.getAttribute("aria-expanded")).toBe("false");
    expect(toggleButton.getAttribute("aria-controls")).toBeTruthy();
    expect(toggleClasses).toContain("w-full");
    expect(toggleClasses).toContain("min-h-6");
    expect(toggleClasses).not.toContain("after:top-full");
    expect(toggleClasses).not.toContain("after:h-3");
    expect(toggleButton.contains(within(contextStrip).getByText("ready"))).toBe(
      true
    );
    expect(toggleButton.contains(within(contextStrip).getByText("1:1"))).toBe(
      true
    );

    fireEvent.click(within(contextStrip).getByText("ready"));
    flush();
    expect(toggleButton.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(within(contextStrip).getByText("1:1"));
    flush();
    expect(toggleButton.getAttribute("aria-expanded")).toBe("false");
  });

  it("displays all five engine statuses and the Execution Stale badge in the collapsed context strip", async () => {
    let resolveEngine!: (entry: MockEngineEntry | null) => void;
    engineResolver = () =>
      new Promise<MockEngineEntry | null>((resolve) => {
        resolveEngine = resolve;
      });
    currentEngineMemo = createEngineAccessor();
    commands = createTestCommands();

    const { getByRole } = renderMobileBar();
    const contextStrip = getByRole("navigation", { name: "Workspace actions" })
      .children[1] as HTMLElement;

    expect(within(contextStrip).getByText("initializing")).toBeTruthy();

    resolveEngine({
      engineId: "quickjs",
      initParams: {
        language: "javascript",
        ...engineRegistry.getDefinition("quickjs").defaultInitParams,
      },
      language: "javascript",
    });

    await waitFor(() => {
      expect(within(contextStrip).getByText("ready")).toBeTruthy();
    });

    setMockIsRunning(true);
    setMockIsDirty(true);
    flush();
    expect(within(contextStrip).getByText("running")).toBeTruthy();
    expect(within(contextStrip).getByText("Execution Stale")).toBeTruthy();

    setMockIsRunning(false);
    setMockIsDirty(false);
    setMockIsTrustRequired(true);
    flush();
    engineResolver = null;
    affects(currentEngineMemo);
    void refresh(currentEngineMemo);
    flush();
    await waitFor(() => {
      expect(within(contextStrip).getByText("blocked")).toBeTruthy();
    });

    setMockIsTrustRequired(false);
    engineResolver = () => Promise.reject(new Error("WASM load failed"));
    affects(currentEngineMemo);
    void refresh(currentEngineMemo).catch(() => undefined);
    flush();

    await waitFor(() => {
      expect(within(contextStrip).getByText("error")).toBeTruthy();
    });
  });

  it("switches the collapsed context metric between Code cursor dimensions and Output summary", () => {
    const { getByRole, setActivePane } = renderMobileBar();
    const contextStrip = getByRole("navigation", { name: "Workspace actions" })
      .children[1] as HTMLElement;

    expect(within(contextStrip).getByText("1:1")).toBeTruthy();

    setMockCursorPosition({
      column: 10,
      line: 2,
      selectionLength: 42,
      selectionLines: 4,
    });
    flush();
    expect(within(contextStrip).getByText("2:10 (4l, 42c)")).toBeTruthy();

    setActivePane("console");
    flush();
    expect(within(contextStrip).getByText("0 entries")).toBeTruthy();

    setMockStatsOverride({
      evictedEntries: 0,
      maxMemoryBytes: 64 * 1024 * 1024,
      retainedEntries: 1,
      usedBytes: 1024,
    });
    flush();
    expect(within(contextStrip).getByText("1 entry")).toBeTruthy();

    setMockStatsOverride({
      evictedEntries: 0,
      maxMemoryBytes: 64 * 1024 * 1024,
      retainedEntries: 1200,
      usedBytes: 1024,
    });
    flush();
    expect(within(contextStrip).getByText("1.2k entries")).toBeTruthy();

    setMockStatsOverride({
      evictedEntries: 612_000,
      maxMemoryBytes: 64 * 1024 * 1024,
      retainedEntries: 1_834_221,
      usedBytes: 61.8 * 1024 * 1024,
    });
    flush();
    expect(
      within(contextStrip).getByText("1.8m entries - 612k dropped")
    ).toBeTruthy();
  });

  it("expands upward above the summary row with a capped scrollable read-only panel and zero shadows", () => {
    const { getByRole, queryByRole } = renderMobileBar();
    const contextStrip = getByRole("navigation", { name: "Workspace actions" })
      .children[1] as HTMLElement;
    const toggleButton = within(contextStrip).getByRole("button", {
      name: "Expand session telemetry",
    });

    expect(queryByRole("region", { name: "Session telemetry" })).toBeNull();

    fireEvent.click(toggleButton);
    flush();

    expect(toggleButton.getAttribute("aria-expanded")).toBe("true");
    expect(toggleButton.getAttribute("aria-label")).toBe(
      "Collapse session telemetry"
    );

    const panel = within(contextStrip).getByRole("region", {
      name: "Session telemetry",
    });
    const tray = contextStrip.firstElementChild as HTMLElement;
    const trayClasses = tray.className.split(" ");
    expect(panel.id).toBe(toggleButton.getAttribute("aria-controls"));
    expect(tray.getAttribute("data-state")).toBe("expanded");
    expect(tray.contains(panel)).toBe(true);
    expect(tray.nextElementSibling).toBe(toggleButton);
    expect(trayClasses).toContain("grid-rows-[1fr]");
    expect(trayClasses).toContain("opacity-100");
    expect(trayClasses).toContain("ease-out-strong");
    expect(trayClasses).toContain("duration-250");
    expect(trayClasses).toContain("motion-reduce:transition-none");
    expect(panel.className.split(" ")).toContain("max-h-[55dvh]");
    expect(panel.className.split(" ")).toContain("overflow-y-auto");
    expect(
      panel.className.split(" ").some((cls) => cls.startsWith("shadow"))
    ).toBe(false);

    // Strictly read-only: only the full-strip toggle button exists inside the context bar.
    expect(within(contextStrip).getAllByRole("button")).toEqual([toggleButton]);
    expect(
      contextStrip.querySelectorAll("input, select, textarea, a").length
    ).toBe(0);
  });

  it("animates expand and collapse cleanly, interrupts mid-collapse, and unmounts after exit", () => {
    vi.useFakeTimers();

    const { getByRole, queryByRole } = renderMobileBar();
    const contextStrip = getByRole("navigation", { name: "Workspace actions" })
      .children[1] as HTMLElement;
    const tray = contextStrip.firstElementChild as HTMLElement;
    const clipWrapper = tray.firstElementChild as HTMLElement;
    const toggleButton = within(contextStrip).getByRole("button", {
      name: "Expand session telemetry",
    });

    expect(tray.getAttribute("data-state")).toBe("collapsed");
    expect(tray.getAttribute("aria-hidden")).toBe("true");
    expect(tray.hasAttribute("inert")).toBe(true);
    expect(tray.className.split(" ")).toContain("grid-rows-[0fr]");
    expect(tray.className.split(" ")).toContain("opacity-0");
    expect(tray.className.split(" ")).toContain("duration-150");
    expect(contextStrip.querySelector("section")).toBeNull();

    fireEvent.click(toggleButton);
    flush();

    expect(tray.getAttribute("data-state")).toBe("expanded");
    expect(tray.hasAttribute("aria-hidden")).toBe(false);
    expect(tray.hasAttribute("inert")).toBe(false);
    expect(tray.className.split(" ")).toContain("grid-rows-[1fr]");
    expect(tray.className.split(" ")).toContain("opacity-100");
    expect(tray.className.split(" ")).toContain("duration-250");
    expect(clipWrapper.className.split(" ")).toContain("translate-y-0");
    expect(contextStrip.querySelector("section")).not.toBeNull();

    fireEvent.click(toggleButton);
    flush();

    // Keep the panel mounted while the exit transition runs so the collapse animates.
    expect(tray.getAttribute("data-state")).toBe("collapsed");
    expect(tray.getAttribute("aria-hidden")).toBe("true");
    expect(tray.hasAttribute("inert")).toBe(true);
    expect(tray.className.split(" ")).toContain("grid-rows-[0fr]");
    expect(tray.className.split(" ")).toContain("opacity-0");
    expect(tray.className.split(" ")).toContain("duration-150");
    expect(clipWrapper.className.split(" ")).toContain("translate-y-2");
    expect(queryByRole("region", { name: "Session telemetry" })).toBeNull();
    expect(contextStrip.querySelector("section")).not.toBeNull();

    // Re-open before the exit timer elapses to verify interruption cancels unmount.
    vi.advanceTimersByTime(80);
    fireEvent.click(toggleButton);
    flush();
    vi.advanceTimersByTime(200);
    flush();

    expect(tray.getAttribute("data-state")).toBe("expanded");
    expect(contextStrip.querySelector("section")).not.toBeNull();

    // Collapse and verify transitionend unmounts the panel immediately.
    fireEvent.click(toggleButton);
    flush();
    const transitionEnd = new Event("transitionend", { bubbles: true });
    Object.defineProperty(transitionEnd, "propertyName", {
      value: "grid-template-rows",
    });
    tray.dispatchEvent(transitionEnd);
    flush();
    expect(contextStrip.querySelector("section")).toBeNull();

    // Re-open, collapse, and verify fallback timer unmounts when transitionend is suppressed.
    fireEvent.click(toggleButton);
    flush();
    expect(contextStrip.querySelector("section")).not.toBeNull();
    fireEvent.click(toggleButton);
    flush();
    vi.advanceTimersByTime(180);
    flush();
    expect(contextStrip.querySelector("section")).toBeNull();
  });

  it("renders session, glossary-aligned output, cursor, and QuickJS parameter telemetry in the expanded panel", () => {
    setMockDisplayName("Demo Project");
    setMockCursorPosition({
      column: 10,
      line: 2,
      selectionLength: 42,
      selectionLines: 4,
    });
    setMockStatsOverride({
      evictedEntries: 0,
      maxMemoryBytes: 64 * 1024 * 1024,
      retainedEntries: 1200,
      usedBytes: 3 * 1024 * 1024,
    });

    const { getByRole } = renderMobileBar();
    const contextStrip = getByRole("navigation", { name: "Workspace actions" })
      .children[1] as HTMLElement;

    fireEvent.click(
      within(contextStrip).getByRole("button", {
        name: "Expand session telemetry",
      })
    );
    flush();

    const panel = within(contextStrip).getByRole("region", {
      name: "Session telemetry",
    });
    const text = panel.textContent ?? "";

    expect(text).toContain("Demo Project");
    expect(text).toContain("javascript");
    expect(text).toContain("quickjs");
    expect(text).toContain("In memory");
    expect(text).toContain("1,200 entries");
    expect(text).toContain("Dropped");
    expect(text).toContain("0 entries");
    expect(text).toContain("Total emitted");
    expect(text).toContain("Memory");
    expect(text).toContain("3.0 MB / 64.0 MB");
    expect(text).not.toContain(
      "Oldest entries are dropped when output memory reaches the limit."
    );
    expect(text).toContain("Execution Timeout (s)");
    expect(text).toContain("30");
    expect(text).toContain("Max Output Memory (MB)");
    expect(text).toContain("64");
    expect(text).toContain("Max Active Timers");
    expect(text).toContain("1024");
    expect(text).toContain("Max Fetch Response (MB)");
    expect(text).toContain("4");
    expect(text).toContain("Line");
    expect(text).toContain("2");
    expect(text).toContain("Column");
    expect(text).toContain("10");
    expect(text).toContain("Selection");
    expect(text).toContain("4l, 42c");

    setMockActiveInitParams({
      language: "javascript",
      maxFetchResponseBytes: 8 * 1024 * 1024,
      maxOutputMemory: 128 * 1024 * 1024,
      maxTimers: 2048,
      timeout: 45_000,
    });
    setMockStatsOverride({
      evictedEntries: 612_000,
      maxMemoryBytes: 64 * 1024 * 1024,
      retainedEntries: 1_834_221,
      usedBytes: 61.8 * 1024 * 1024,
    });
    flush();

    const updatedText = panel.textContent ?? "";
    expect(updatedText).toContain("1,834,221 entries");
    expect(updatedText).toContain("612,000 entries");
    expect(updatedText).toContain("2,446,221 entries");
    expect(updatedText).toContain("61.8 MB / 64.0 MB");
    expect(updatedText).toContain(
      "Oldest entries are dropped when output memory reaches the limit."
    );
    expect(updatedText).toContain("45");
    expect(updatedText).toContain("128");
    expect(updatedText).toContain("2048");
    expect(updatedText).toContain("8");
  });

  it("formats MicroPython parameter descriptors dynamically and omits QuickJS-only descriptors", async () => {
    setMockActiveEngineId("micropython");
    setMockActiveLanguage("python");
    setMockActiveInitParams({
      language: "python",
      maxOutputMemory: 96 * 1024 * 1024,
      timeout: 15_000,
    });
    flush();

    const { getByRole } = renderMobileBar();
    const contextStrip = getByRole("navigation", { name: "Workspace actions" })
      .children[1] as HTMLElement;

    fireEvent.click(
      within(contextStrip).getByRole("button", {
        name: "Expand session telemetry",
      })
    );
    flush();

    const panel = within(contextStrip).getByRole("region", {
      name: "Session telemetry",
    });

    await waitFor(() => {
      const text = panel.textContent ?? "";
      expect(text).toContain("python");
      expect(text).toContain("micropython");
      expect(text).toContain("Execution Timeout (s)");
      expect(text).toContain("15");
      expect(text).toContain("Max Output Memory (MB)");
      expect(text).toContain("96");
      expect(text).not.toContain("Max Active Timers");
      expect(text).not.toContain("Max Fetch Response (MB)");
      expect(text).toContain("None");
    });
  });

  it("keeps expanded telemetry available with descriptor defaults during initializing, blocked, and error states", async () => {
    let resolveEngine!: (entry: MockEngineEntry | null) => void;
    engineResolver = () =>
      new Promise<MockEngineEntry | null>((resolve) => {
        resolveEngine = resolve;
      });
    currentEngineMemo = createEngineAccessor();
    commands = createTestCommands();

    const { getByRole } = renderMobileBar();
    const contextStrip = getByRole("navigation", { name: "Workspace actions" })
      .children[1] as HTMLElement;

    fireEvent.click(
      within(contextStrip).getByRole("button", {
        name: "Expand session telemetry",
      })
    );
    flush();

    const panel = within(contextStrip).getByRole("region", {
      name: "Session telemetry",
    });
    expect(panel.textContent).toContain("initializing");
    expect(panel.textContent).toContain("Untitled");
    expect(panel.textContent).toContain("Max Active Timers");
    expect(panel.textContent).toContain("1024");
    expect(panel.textContent).toContain(
      "Showing defaults while the engine is unavailable."
    );

    resolveEngine(null);
    await waitFor(() => {
      expect(panel.textContent).toContain("blocked");
    });
    expect(panel.textContent).toContain("1024");

    engineResolver = () => Promise.reject(new Error("WASM load failed"));
    affects(currentEngineMemo);
    void refresh(currentEngineMemo).catch(() => undefined);
    flush();

    await waitFor(() => {
      expect(panel.textContent).toContain("error");
    });
    expect(panel.textContent).toContain("Max Output Memory (MB)");
    expect(panel.textContent).toContain("64");
  });

  it("collapses the expanded tray on a second chevron tap", () => {
    const { getByRole, queryByRole } = renderMobileBar();
    const contextStrip = getByRole("navigation", { name: "Workspace actions" })
      .children[1] as HTMLElement;
    const expandButton = within(contextStrip).getByRole("button", {
      name: "Expand session telemetry",
    });

    fireEvent.click(expandButton);
    flush();
    expect(queryByRole("region", { name: "Session telemetry" })).not.toBeNull();

    fireEvent.click(
      within(contextStrip).getByRole("button", {
        name: "Collapse session telemetry",
      })
    );
    flush();

    expect(queryByRole("region", { name: "Session telemetry" })).toBeNull();
    expect(expandButton.getAttribute("aria-expanded")).toBe("false");
  });

  it("collapses the expanded tray on outside pointerDown or mouseDown but stays open on inside taps", () => {
    const { getByRole, queryByRole } = renderMobileBar();
    const nav = getByRole("navigation", { name: "Workspace actions" });
    const upperCapsule = nav.firstElementChild as HTMLElement;
    const contextStrip = nav.children[1] as HTMLElement;

    fireEvent.click(
      within(contextStrip).getByRole("button", {
        name: "Expand session telemetry",
      })
    );
    flush();

    const panel = within(contextStrip).getByRole("region", {
      name: "Session telemetry",
    });

    fireEvent.pointerDown(panel);
    fireEvent.mouseDown(panel);
    fireEvent.pointerDown(upperCapsule);
    fireEvent.mouseDown(upperCapsule);
    flush();
    expect(queryByRole("region", { name: "Session telemetry" })).not.toBeNull();

    fireEvent.pointerDown(document.body);
    flush();
    expect(queryByRole("region", { name: "Session telemetry" })).toBeNull();

    fireEvent.click(
      within(contextStrip).getByRole("button", {
        name: "Expand session telemetry",
      })
    );
    flush();
    expect(queryByRole("region", { name: "Session telemetry" })).not.toBeNull();

    fireEvent.mouseDown(document.body);
    flush();
    expect(queryByRole("region", { name: "Session telemetry" })).toBeNull();
  });

  it("collapses on Escape, restores focus to the chevron button, and ignores defaultPrevented Escape events", () => {
    const { getByRole, queryByRole, unmount } = renderMobileBar();
    const contextStrip = getByRole("navigation", { name: "Workspace actions" })
      .children[1] as HTMLElement;
    const toggleButton = within(contextStrip).getByRole("button", {
      name: "Expand session telemetry",
    });

    fireEvent.click(toggleButton);
    flush();
    expect(queryByRole("region", { name: "Session telemetry" })).not.toBeNull();

    // Already-consumed Escape (for example, handled by the More dropdown) leaves the tray open.
    const consumedEscape = new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      key: "Escape",
    });
    consumedEscape.preventDefault();
    document.dispatchEvent(consumedEscape);
    flush();
    expect(queryByRole("region", { name: "Session telemetry" })).not.toBeNull();

    // Unconsumed Escape collapses the tray and moves focus back to the chevron toggle.
    fireEvent.keyDown(document, { key: "Escape" });
    flush();
    expect(queryByRole("region", { name: "Session telemetry" })).toBeNull();
    expect(document.activeElement).toBe(toggleButton);

    // Reopen and unmount to ensure listeners clean up without errors.
    fireEvent.click(toggleButton);
    flush();
    const removeEventListenerSpy = vi.spyOn(document, "removeEventListener");
    unmount();
    expect(removeEventListenerSpy).toHaveBeenCalledWith(
      "pointerdown",
      expect.any(Function)
    );
    expect(removeEventListenerSpy).toHaveBeenCalledWith(
      "mousedown",
      expect.any(Function)
    );
    expect(removeEventListenerSpy).toHaveBeenCalledWith(
      "keydown",
      expect.any(Function)
    );
    removeEventListenerSpy.mockRestore();
  });

  describe("virtual keyboard suppression", () => {
    interface MockVisualViewport extends EventTarget {
      height: number;
      scale?: number;
      width: number;
    }

    const originalInnerWidthDescriptor = Object.getOwnPropertyDescriptor(
      window,
      "innerWidth"
    );
    const originalInnerHeightDescriptor = Object.getOwnPropertyDescriptor(
      window,
      "innerHeight"
    );
    const originalVisualViewportDescriptor = Object.getOwnPropertyDescriptor(
      window,
      "visualViewport"
    );

    function setViewportSize(width: number, height: number) {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: width,
        writable: true,
      });
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: height,
        writable: true,
      });
    }

    function createAndInstallVisualViewport(
      height: number,
      width = 390
    ): MockVisualViewport {
      const viewport = new EventTarget() as MockVisualViewport;
      viewport.height = height;
      viewport.width = width;
      Object.defineProperty(window, "visualViewport", {
        configurable: true,
        value: viewport,
        writable: true,
      });
      return viewport;
    }

    function restoreViewport() {
      if (originalInnerWidthDescriptor) {
        Object.defineProperty(
          window,
          "innerWidth",
          originalInnerWidthDescriptor
        );
      }
      if (originalInnerHeightDescriptor) {
        Object.defineProperty(
          window,
          "innerHeight",
          originalInnerHeightDescriptor
        );
      }
      if (originalVisualViewportDescriptor) {
        Object.defineProperty(
          window,
          "visualViewport",
          originalVisualViewportDescriptor
        );
      } else {
        Reflect.deleteProperty(window, "visualViewport");
      }
    }

    afterEach(() => {
      restoreViewport();
    });

    it("hides the dock and collapses the expanded tray when visualViewport shrinks past 150px on mobile, then restores collapsed", () => {
      setViewportSize(390, 844);
      const viewport = createAndInstallVisualViewport(844, 390);

      const { getByRole, queryByRole } = renderMobileBar();
      const contextStrip = getByRole("navigation", {
        name: "Workspace actions",
      }).children[1] as HTMLElement;
      fireEvent.click(
        within(contextStrip).getByRole("button", {
          name: "Expand session telemetry",
        })
      );
      flush();
      expect(
        queryByRole("region", { name: "Session telemetry" })
      ).not.toBeNull();

      viewport.height = 694;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(
        queryByRole("navigation", { name: "Workspace actions" })
      ).not.toBeNull();
      expect(
        queryByRole("region", { name: "Session telemetry" })
      ).not.toBeNull();

      viewport.height = 693;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(
        queryByRole("navigation", { name: "Workspace actions" })
      ).toBeNull();
      expect(queryByRole("region", { name: "Session telemetry" })).toBeNull();

      viewport.height = 844;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      const restoredNav = getByRole("navigation", {
        name: "Workspace actions",
      });
      const restoredStrip = restoredNav.children[1] as HTMLElement;
      const restoredToggle = within(restoredStrip).getByRole("button", {
        name: "Expand session telemetry",
      });
      expect(restoredToggle.getAttribute("aria-expanded")).toBe("false");
      expect(queryByRole("region", { name: "Session telemetry" })).toBeNull();

      // Reopening the tray still supports outside click and Escape collapse.
      fireEvent.click(restoredToggle);
      flush();
      expect(
        queryByRole("region", { name: "Session telemetry" })
      ).not.toBeNull();
      fireEvent.pointerDown(document.body);
      flush();
      expect(queryByRole("region", { name: "Session telemetry" })).toBeNull();

      fireEvent.click(
        within(restoredStrip).getByRole("button", {
          name: "Expand session telemetry",
        })
      );
      flush();
      expect(
        queryByRole("region", { name: "Session telemetry" })
      ).not.toBeNull();
      fireEvent.keyDown(document, { key: "Escape" });
      flush();
      expect(queryByRole("region", { name: "Session telemetry" })).toBeNull();
    });

    it("preserves unread and error indicator dots for output emitted while the virtual keyboard hides the dock", () => {
      setViewportSize(390, 844);
      const viewport = createAndInstallVisualViewport(844, 390);

      const { getByRole, queryByRole } = renderMobileBar();

      viewport.height = 500;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(
        queryByRole("navigation", { name: "Workspace actions" })
      ).toBeNull();

      appendOutputAndFlush("log", "background line");

      viewport.height = 844;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      const unreadDot = getByRole("navigation", {
        name: "Workspace actions",
      }).querySelector('[data-indicator="unread"]');
      expect(unreadDot).not.toBeNull();

      viewport.height = 500;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(
        queryByRole("navigation", { name: "Workspace actions" })
      ).toBeNull();

      appendOutputAndFlush("error", "background failure");

      viewport.height = 844;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      const errorDot = getByRole("navigation", {
        name: "Workspace actions",
      }).querySelector('[data-indicator="error"]');
      expect(errorDot).not.toBeNull();
    });

    it("closes the More overflow dropdown with no orphaned menu portal when the virtual keyboard opens", () => {
      setViewportSize(390, 844);
      const viewport = createAndInstallVisualViewport(844, 390);

      const { getByRole, queryByRole } = renderMobileBar();
      fireEvent.click(getByRole("button", { name: "More" }));
      flush();
      expect(screen.queryByRole("menu")).not.toBeNull();

      viewport.height = 500;
      viewport.dispatchEvent(new Event("resize"));
      flush();

      expect(
        queryByRole("navigation", { name: "Workspace actions" })
      ).toBeNull();
      expect(screen.queryByRole("menu")).toBeNull();
      expect(document.body.querySelector('[role="menu"]')).toBeNull();
    });

    it("keeps the dock visible on narrow viewports on focus, text selection, or simultaneous layout and visual resize", () => {
      setViewportSize(390, 844);
      const viewport = createAndInstallVisualViewport(844, 390);

      const { getByRole } = renderMobileBar();
      const input = document.createElement("input");
      document.body.append(input);

      try {
        input.focus();
        input.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        document.dispatchEvent(new Event("selectionchange"));
        flush();
        expect(
          getByRole("navigation", { name: "Workspace actions" })
        ).toBeTruthy();

        setViewportSize(390, 600);
        viewport.height = 600;
        window.dispatchEvent(new Event("resize"));
        viewport.dispatchEvent(new Event("resize"));
        flush();
        expect(
          getByRole("navigation", { name: "Workspace actions" })
        ).toBeTruthy();
      } finally {
        input.remove();
      }
    });

    it("does not suppress the dock on desktop viewports and reacts when resizing across 768px", () => {
      setViewportSize(1024, 768);
      const viewport = createAndInstallVisualViewport(768, 1024);

      const { queryByRole } = renderMobileBar();

      viewport.height = 400;
      viewport.dispatchEvent(new Event("resize"));
      flush();
      expect(
        queryByRole("navigation", { name: "Workspace actions" })
      ).not.toBeNull();

      // Shrinking below 768px while a keyboard height drop is active hides the dock.
      setViewportSize(767, 768);
      viewport.width = 767;
      window.dispatchEvent(new Event("resize"));
      flush();
      expect(
        queryByRole("navigation", { name: "Workspace actions" })
      ).toBeNull();

      // Expanding back to 768px restores visibility without suppressing on desktop.
      setViewportSize(768, 768);
      viewport.width = 768;
      window.dispatchEvent(new Event("resize"));
      flush();
      expect(
        queryByRole("navigation", { name: "Workspace actions" })
      ).not.toBeNull();
    });

    it("keeps the dock visible when pinch-to-zoom shrinks visualViewport height without an open keyboard", () => {
      setViewportSize(390, 844);
      const viewport = createAndInstallVisualViewport(844, 390);
      viewport.scale = 1;

      const { queryByRole } = renderMobileBar();

      viewport.scale = 2.5;
      viewport.height = 337.6;
      viewport.dispatchEvent(new Event("resize"));
      flush();

      expect(
        queryByRole("navigation", { name: "Workspace actions" })
      ).not.toBeNull();
    });
  });
});
