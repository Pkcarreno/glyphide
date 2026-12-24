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
  language: string;
}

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
const [mockIsTrustRequired, setMockIsTrustRequired] = createSignal(false);
const [mockUpdateAvailable, setMockUpdateAvailable] = createSignal(false);
const [mockRunState, setMockRunState] = createSignal(0);
const [mockExecutionState, setMockExecutionState] = createSignal(0);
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
      const entry = { engineId: "quickjs", language: "javascript" };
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
    notifications: {
      activeToasts: () => [],
      dismissToast: vi.fn(),
      dispatchNotification: vi.fn(),
      dispose: vi.fn(),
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
      activeEngineId: () => "quickjs",
      activeLanguage: () => "javascript",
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
      activeEngineId: () => "quickjs",
      activeLanguage: () => "javascript",
      engine: currentEngineMemo,
      executionState: () => mockExecutionState(),
      isBlocked: () => mockIsTrustRequired(),
      isRunning: () => mockIsRunning(),
    },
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
    setMockIsTrustRequired(false);
    setMockUpdateAvailable(false);
    setMockRunState(0);
    setMockExecutionState(0);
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
      "bottom-[calc(env(safe-area-inset-bottom)+0.75rem)]"
    );
    expect(navClasses).toContain("z-30");
    expect(capsuleClasses).toContain("bg-surface");
    expect(capsuleClasses).toContain("border");
    expect(capsuleClasses).toContain("border-outline");
    expect(capsuleClasses).toContain("rounded-xl");
    expect(capsuleClasses.some((cls) => cls.startsWith("shadow"))).toBe(false);

    const buttons = within(capsule).getAllByRole("button");
    for (const button of buttons) {
      expect(button.className.split(" ")).toContain("min-h-11");
    }
  });

  it("switches activePane between Code and Output via a single compact button", () => {
    const { container, getActivePane, getByRole } = renderMobileBar();

    expect(container.querySelector("fieldset")).toBeNull();
    const switchButton = getByRole("button", { name: "Switch to Output" });
    expect(switchButton.textContent).toBe("Output");
    expect(switchButton.getAttribute("aria-pressed")).toBeNull();
    expect(switchButton.className.split(" ")).toContain("min-h-11");
    expect(switchButton.className.split(" ")).toContain("min-w-22");
    expect(getActivePane()).toBe("editor");

    fireEvent.click(switchButton);
    flush();

    expect(getActivePane()).toBe("console");
    expect(getByRole("button", { name: "Switch to Code" }).textContent).toBe(
      "Code"
    );

    fireEvent.click(getByRole("button", { name: "Switch to Code" }));
    flush();

    expect(getActivePane()).toBe("editor");
    expect(getByRole("button", { name: "Switch to Output" }).textContent).toBe(
      "Output"
    );
  });

  it("shows an Acid Lime unread dot on new output while in Code, elevates to error red on Error or Stderr, and clears on Output or clearEntries", () => {
    const { getByRole, setActivePane } = renderMobileBar();
    const switchButton = getByRole("button", { name: "Switch to Output" });

    expect(switchButton.querySelector("[data-indicator]")).toBeNull();

    appendOutputAndFlush("log", "hello");
    const unreadDot = switchButton.querySelector("[data-indicator]");
    expect(unreadDot).not.toBeNull();
    expect(unreadDot?.getAttribute("data-indicator")).toBe("unread");
    expect(unreadDot?.className).toContain("bg-primary");
    expect(unreadDot?.className).toContain("absolute");

    appendOutputAndFlush("error", "boom");
    const errorDot = switchButton.querySelector("[data-indicator]");
    expect(errorDot?.getAttribute("data-indicator")).toBe("error");
    expect(errorDot?.className).toContain("bg-error");

    appendOutputAndFlush("log", "after error");
    expect(
      switchButton
        .querySelector("[data-indicator]")
        ?.getAttribute("data-indicator")
    ).toBe("error");

    fireEvent.click(switchButton);
    flush();
    expect(
      getByRole("button", { name: "Switch to Code" }).querySelector(
        "[data-indicator]"
      )
    ).toBeNull();

    setActivePane("editor");
    flush();
    appendOutputAndFlush("stderr", "trace");
    expect(
      getByRole("button", { name: "Switch to Output" })
        .querySelector("[data-indicator]")
        ?.getAttribute("data-indicator")
    ).toBe("error");

    outputModel.clearEntries();
    flush();
    expect(
      getByRole("button", { name: "Switch to Output" }).querySelector(
        "[data-indicator]"
      )
    ).toBeNull();
  });

  it("updates the unread indicator when duplicate tail rows fold and resets prior error on new generation", () => {
    const { getByRole, setActivePane } = renderMobileBar();
    const switchButton = getByRole("button", { name: "Switch to Output" });

    appendOutputAndFlush("error", "repeat me");
    expect(
      switchButton
        .querySelector("[data-indicator]")
        ?.getAttribute("data-indicator")
    ).toBe("error");

    setActivePane("console");
    flush();
    setActivePane("editor");
    flush();
    expect(
      getByRole("button", { name: "Switch to Output" }).querySelector(
        "[data-indicator]"
      )
    ).toBeNull();

    appendOutputAndFlush("error", "repeat me");
    expect(
      getByRole("button", { name: "Switch to Output" })
        .querySelector("[data-indicator]")
        ?.getAttribute("data-indicator")
    ).toBe("error");

    outputModel.clearEntries();
    flush();
    appendOutputAndFlush("log", "fresh run");
    expect(
      getByRole("button", { name: "Switch to Output" })
        .querySelector("[data-indicator]")
        ?.getAttribute("data-indicator")
    ).toBe("unread");
  });

  it("resolves primary action button priority strictly: Trust > Retry > Stop > Run", async () => {
    // 1. Default ready state -> Acid Lime Run button.
    const { getByRole, queryByRole } = renderMobileBar();
    const runButton = getByRole("button", { name: "Run" });
    expect(runButton.className).toContain("bg-primary");
    expect(runButton.className).toContain("text-on-primary");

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

    fireEvent.click(getByRole("button", { name: "Switch to Code" }));
    flush();
    expect(getActivePane()).toBe("editor");

    fireEvent.click(getByRole("button", { name: "Switch to Output" }));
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

    resolveEngine({ engineId: "quickjs", language: "javascript" });
  });

  it("never switches activePane on debounced Auto-Run and updates only the indicator dot", () => {
    vi.useFakeTimers();
    mockAutoRunEnabled = true;

    const { getActivePane, getByRole } = renderMobileBar({
      onUpdateBuffer: (code) => commands.updateBuffer(code),
    });
    const switchButton = getByRole("button", { name: "Switch to Output" });

    expect(getActivePane()).toBe("editor");
    expect(switchButton.querySelector("[data-indicator]")).toBeNull();

    fireEvent.click(getByRole("button", { name: "Trigger auto-run edit" }));
    vi.advanceTimersByTime(250);
    flushAnimationFrames();

    expect(getActivePane()).toBe("editor");
    expect(
      switchButton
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
    expect(menuClasses).toContain("rounded-xl");
    expect(menuClasses).toContain("shadow-none");
    expect(
      menuClasses.some(
        (cls) => cls.startsWith("shadow-") && cls !== "shadow-none"
      )
    ).toBe(false);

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
});
