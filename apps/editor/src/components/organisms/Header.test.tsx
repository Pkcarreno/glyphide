import { render, waitFor } from "@solidjs/testing-library";
import { action, createSignal, flush } from "solid-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Header } from "./Header.tsx";

vi.spyOn(console, "info").mockImplementation(() => {
  /* Suppress info logs in test */
});

let runActionDeferred: {
  reject: (reason?: unknown) => void;
  resolve: () => void;
} | null = null;
const [mockRunState, setMockRunState] = createSignal(0);
const [mockExecutionState, setMockExecutionState] = createSignal(0);

const runCodeImpl = action(function* () {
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
    // Allow error rollback tests to settle cleanly
  }
});

const runCodeMock = vi.fn(() => runCodeImpl());
const interruptExecutionMock = vi.fn(() => {
  runActionDeferred?.reject(new Error("Interrupted"));
});
const openOverlayMock = vi.fn();
const toggleOverlayMock = vi.fn();
const openShareMock = vi.fn();
const applyUpdateMock = vi.fn();
const [mockIsRunning, setMockIsRunning] = createSignal(false);

vi.mock("../../core/pwa-registration", () => ({
  usePwaUpdate: () => ({
    applyUpdate: applyUpdateMock,
    updateAvailable: () => false,
  }),
}));

vi.mock("../../core/context", () => ({
  useEditor: () => ({
    commands: {
      interruptExecution: interruptExecutionMock,
      openShare: openShareMock,
      runCode: runCodeMock,
      runState: () => mockRunState(),
    },
    engine: {
      executionState: () => mockExecutionState(),
      isRunning: () => mockIsRunning(),
    },
    overlays: {
      open: openOverlayMock,
      toggle: toggleOverlayMock,
    },
    session: {
      displayName: () => "TEST_PROJECT",
      isTrustRequired: () => false,
      projectName: () => "TEST_PROJECT",
    },
    shortcuts: {
      getBinding: () => undefined,
    },
  }),
}));

const RUN_REGEX = /Run/u;
const STOP_REGEX = /stop/iu;

describe("Header", () => {
  beforeEach(() => {
    runActionDeferred = null;
    runCodeMock.mockClear();
    interruptExecutionMock.mockClear();
    openOverlayMock.mockClear();
    toggleOverlayMock.mockClear();
    openShareMock.mockClear();
    applyUpdateMock.mockClear();
    setMockIsRunning(false);
    flush();
  });

  it("binds Run button spinner and disabled state to isPending while action is in flight", async () => {
    runActionDeferred = {
      reject: () => undefined,
      resolve: () => undefined,
    };
    const { getAllByRole, queryByRole } = render(() => <Header />);

    const runButton = getAllByRole("button", {
      name: RUN_REGEX,
    })[0] as HTMLButtonElement;
    expect(runButton.disabled).toBe(false);
    expect(runButton.querySelector("svg.animate-spin")).toBeNull();
    expect(queryByRole("button", { name: STOP_REGEX })).toBeNull();

    runButton.click();
    flush();

    expect(runButton.disabled).toBe(true);
    expect(runButton.querySelector("svg.animate-spin")).toBeTruthy();
    const stopButton = queryByRole("button", {
      name: STOP_REGEX,
    }) as HTMLButtonElement | null;
    expect(stopButton).toBeTruthy();
    expect(stopButton?.disabled).toBe(false);

    runActionDeferred.resolve();

    await waitFor(() => {
      expect(runButton.disabled).toBe(false);
      expect(runButton.querySelector("svg.animate-spin")).toBeNull();
      expect(queryByRole("button", { name: STOP_REGEX })).toBeNull();
    });
  });

  it("reverts Run button pending state cleanly when execution is interrupted via Stop button", async () => {
    runActionDeferred = {
      reject: () => undefined,
      resolve: () => undefined,
    };
    const { getAllByRole, getByRole, queryByRole } = render(() => <Header />);

    const runButton = getAllByRole("button", {
      name: RUN_REGEX,
    })[0] as HTMLButtonElement;
    runButton.click();
    flush();

    expect(runButton.disabled).toBe(true);
    const stopButton = getByRole("button", { name: STOP_REGEX });
    stopButton.click();

    await waitFor(() => {
      expect(interruptExecutionMock).toHaveBeenCalledOnce();
      expect(runButton.disabled).toBe(false);
      expect(runButton.querySelector("svg.animate-spin")).toBeNull();
      expect(queryByRole("button", { name: STOP_REGEX })).toBeNull();
    });
  });
});
