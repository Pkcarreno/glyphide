import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@solidjs/testing-library";
import {
  affects,
  createMemo,
  createRoot,
  createSignal,
  flush,
  refresh,
} from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEngineRegistry } from "../../core/engine/registry.ts";
import { EngineSettingsModal } from "./EngineSettingsModal.tsx";

const updateEngineConfigMock = vi.fn();
const retryEngineInitMock = vi.fn();
const openOverlayMock = vi.fn();
const closeOverlayMock = vi.fn();
const [mockIsOpen, setMockIsOpen] = createSignal(false);
const [mockIsBlocked, setMockIsBlocked] = createSignal(false);
const [mockIsRunning, setMockIsRunning] = createSignal(false);

interface MockEngineData {
  engineId: string;
  initParams: Record<string, unknown>;
  language: string;
}

interface MockParamDescriptor {
  inputProps?: Record<string, unknown>;
  inputType?: "compact-number" | "text";
  isEditable: boolean;
  key: string;
  label: string;
  toModel?: (val: unknown) => unknown;
  toView?: (val: unknown) => unknown;
}

const DEFAULT_PARAM_DESCRIPTORS: MockParamDescriptor[] = [
  {
    inputProps: { max: 120, min: 1, step: 1 },
    inputType: "compact-number",
    isEditable: true,
    key: "timeout",
    label: "Timeout (s)",
    toModel: (val: unknown) => Number(val) * 1000,
    toView: (val: unknown) => Number(val) / 1000,
  },
  {
    inputType: "text",
    isEditable: false,
    key: "retries",
    label: "Retries",
  },
];

let currentParamDescriptors: MockParamDescriptor[] = DEFAULT_PARAM_DESCRIPTORS;

let engineResolver:
  | (() => MockEngineData | null | Promise<MockEngineData | null>)
  | null = null;
let disposeRoot: (() => void) | null = null;

function createEngineAccessor() {
  let memo!: ReturnType<typeof createMemo<MockEngineData | null>>;
  createRoot((dispose) => {
    disposeRoot = dispose;
    memo = createMemo<MockEngineData | null>(() => {
      if (engineResolver) {
        return engineResolver();
      }
      if (mockIsBlocked()) {
        return null;
      }
      return {
        engineId: "mock-engine",
        initParams: { retries: 3, timeout: 5000 },
        language: "plaintext",
      };
    });
  });
  return memo;
}

let currentEngineMemo = createEngineAccessor();

vi.mock("../../core/context.tsx", () => ({
  useEditor: () => ({
    commands: {
      retryEngineInit: () => {
        retryEngineInitMock();
        affects(currentEngineMemo);
        return refresh(currentEngineMemo).catch(() => undefined);
      },
    },
    engine: {
      activeEngineId: () => "mock-engine",
      activeInitParams: () => ({ retries: 3, timeout: 5000 }),
      engine: currentEngineMemo,
      executionState: () => 0,
      isBlocked: () => mockIsBlocked(),
      isRunning: () => mockIsRunning(),
      updateEngineConfig: updateEngineConfigMock,
    },
    engineRegistry: {
      getDefinition: () => ({
        defaultInitParams: {},
        paramDescriptors: currentParamDescriptors,
      }),
    },
    overlays: {
      close: closeOverlayMock,
      isOpen: (id: string) => id === "engine-settings" && mockIsOpen(),
      open: openOverlayMock,
    },
  }),
}));

afterEach(() => {
  cleanup();
  disposeRoot?.();
  engineResolver = null;
  currentParamDescriptors = DEFAULT_PARAM_DESCRIPTORS;
  setMockIsBlocked(false);
  setMockIsRunning(false);
  flush();
  currentEngineMemo = createEngineAccessor();
  updateEngineConfigMock.mockClear();
  retryEngineInitMock.mockClear();
  openOverlayMock.mockClear();
  closeOverlayMock.mockClear();
});

describe("EngineSettingsModal Apply behavior", () => {
  beforeEach(() => {
    setMockIsOpen(true);
    setMockIsBlocked(false);
    setMockIsRunning(false);
    flush();
    updateEngineConfigMock.mockClear();
    openOverlayMock.mockClear();
    closeOverlayMock.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it("clicking Apply updates engine config with correct patch and closes overlay", () => {
    render(() => <EngineSettingsModal />);

    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "2" } });

    const applyButton = screen.getByRole("button", { name: "Apply" });
    fireEvent.click(applyButton);

    expect(updateEngineConfigMock).toHaveBeenCalledWith({
      retries: 3,
      timeout: 2000,
    });
    expect(closeOverlayMock).toHaveBeenCalledWith("engine-settings");
  });

  it("closing dialog without clicking Apply does NOT update engine config", () => {
    render(() => <EngineSettingsModal />);

    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "3" } });

    const closeButton = screen.getByRole("button", {
      name: "Close engine settings",
    });
    fireEvent.click(closeButton);

    expect(updateEngineConfigMock).not.toHaveBeenCalled();
    expect(closeOverlayMock).toHaveBeenCalledWith("engine-settings");
  });

  it("closing via Escape key does NOT update engine config", () => {
    render(() => <EngineSettingsModal />);

    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "5" } });

    const dialog = screen.getByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });

    expect(updateEngineConfigMock).not.toHaveBeenCalled();
  });
});

describe("EngineSettingsStatus variants and transitions", () => {
  beforeEach(() => {
    setMockIsOpen(true);
    setMockIsBlocked(false);
    setMockIsRunning(false);
    flush();
  });

  afterEach(cleanup);

  it("renders blocked status without editable form when engine is blocked", () => {
    setMockIsBlocked(true);
    flush();
    render(() => <EngineSettingsModal />);

    expect(
      screen.getByText(
        "The engine initializes when you grant trust. Parameters can be modified once initialized."
      )
    ).toBeTruthy();
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
  });

  it("renders error status with retry button and recovers when retried", async () => {
    let shouldFail: boolean;
    shouldFail = true;
    engineResolver = () => {
      if (shouldFail) {
        return Promise.reject(new Error("Init failed"));
      }
      return {
        engineId: "mock-engine",
        initParams: { retries: 3, timeout: 5000 },
        language: "plaintext",
      };
    };
    currentEngineMemo = createEngineAccessor();

    render(() => <EngineSettingsModal />);

    await waitFor(() => {
      expect(
        screen.getByText(
          "Engine initialization failed. Retry to modify parameters."
        )
      ).toBeTruthy();
    });
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();

    shouldFail = false;
    const retryButton = screen.getByRole("button", { name: "Retry" });
    fireEvent.click(retryButton);

    expect(retryEngineInitMock).toHaveBeenCalledOnce();

    await waitFor(() => {
      expect(screen.getByRole("spinbutton")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Apply" })).toBeTruthy();
    });
    expect(
      screen.queryByText(
        "Engine initialization failed. Retry to modify parameters."
      )
    ).toBeNull();
  });

  it("transition: blocked → ready switches from status to editable form", () => {
    setMockIsBlocked(true);
    flush();
    render(() => <EngineSettingsModal />);

    expect(
      screen.getByText(
        "The engine initializes when you grant trust. Parameters can be modified once initialized."
      )
    ).toBeTruthy();
    expect(screen.queryByRole("spinbutton")).toBeNull();

    setMockIsBlocked(false);
    flush();

    const inputReady = screen.getByRole("spinbutton") as HTMLInputElement;
    expect(inputReady.disabled).toBe(false);
    expect(
      screen.queryByText(
        "The engine initializes when you grant trust. Parameters can be modified once initialized."
      )
    ).toBeNull();
  });

  it("transition: ready → running switches from editable form to status", () => {
    render(() => <EngineSettingsModal />);

    const inputReady = screen.getByRole("spinbutton") as HTMLInputElement;
    expect(inputReady.disabled).toBe(false);

    setMockIsRunning(true);
    flush();

    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(
      screen.getByText(
        "The engine is currently running. Stop execution to modify parameters."
      )
    ).toBeTruthy();
  });
});

describe("EngineSettingsModal maxOutputMemory session parameter", () => {
  beforeEach(() => {
    setMockIsOpen(true);
    setMockIsBlocked(false);
    setMockIsRunning(false);
    currentParamDescriptors = [
      {
        inputProps: { max: 512, min: 16, step: 16 },
        inputType: "compact-number",
        isEditable: true,
        key: "maxOutputMemory",
        label: "Max Output Memory (MB)",
        toModel: (val: unknown) => Number(val) * 1024 * 1024,
        toView: (val: unknown) => Number(val) / 1024 / 1024,
      },
    ];
    engineResolver = () => ({
      engineId: "quickjs",
      initParams: { maxOutputMemory: 64 * 1024 * 1024, timeout: 30_000 },
      language: "javascript",
    });
    currentEngineMemo = createEngineAccessor();
    flush();
  });

  afterEach(cleanup);

  it("displays MB value, increments by 16 MB, applies bytes, and writes nothing to localStorage", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    render(() => <EngineSettingsModal />);

    const input = screen.getByLabelText(
      "Max Output Memory (MB)"
    ) as HTMLInputElement;
    expect(input.value).toBe("64");

    fireEvent.click(screen.getByLabelText("Increase"));
    expect(input.value).toBe("80");

    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    expect(updateEngineConfigMock).toHaveBeenCalledWith({
      maxOutputMemory: 80 * 1024 * 1024,
    });
    expect(setItemSpy).not.toHaveBeenCalled();

    setItemSpy.mockRestore();
  });

  it("clamps typed out-of-range maxOutputMemory values", () => {
    render(() => <EngineSettingsModal />);

    const input = screen.getByLabelText(
      "Max Output Memory (MB)"
    ) as HTMLInputElement;

    fireEvent.change(input, { target: { value: "2048" } });
    flush();
    expect(input.value).toBe("512");

    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(updateEngineConfigMock).toHaveBeenCalledWith({
      maxOutputMemory: 512 * 1024 * 1024,
    });
  });
});

describe("EngineSettingsModal QuickJS timer and fetch response parameters", () => {
  beforeEach(() => {
    setMockIsOpen(true);
    setMockIsBlocked(false);
    setMockIsRunning(false);
    const quickjsDefinition = createEngineRegistry().getDefinition("quickjs");
    currentParamDescriptors = quickjsDefinition.paramDescriptors.filter(
      (descriptor) =>
        descriptor.key === "maxTimers" ||
        descriptor.key === "maxFetchResponseBytes"
    );
    engineResolver = () => ({
      engineId: "quickjs",
      initParams: { ...quickjsDefinition.defaultInitParams },
      language: "javascript",
    });
    currentEngineMemo = createEngineAccessor();
    flush();
  });

  afterEach(cleanup);

  it("displays defaults, steps by configured increments, applies model units, and writes nothing to localStorage", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    render(() => <EngineSettingsModal />);

    const timersInput = screen.getByLabelText(
      "Max Active Timers"
    ) as HTMLInputElement;
    const fetchInput = screen.getByLabelText(
      "Max Fetch Response (MB)"
    ) as HTMLInputElement;
    expect(timersInput.value).toBe("1024");
    expect(fetchInput.value).toBe("4");

    const increaseButtons = screen.getAllByLabelText("Increase");
    fireEvent.click(increaseButtons[0]);
    fireEvent.click(increaseButtons[1]);
    expect(timersInput.value).toBe("1088");
    expect(fetchInput.value).toBe("5");

    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    expect(updateEngineConfigMock).toHaveBeenCalledWith({
      maxFetchResponseBytes: 5 * 1024 * 1024,
      maxTimers: 1088,
    });
    expect(setItemSpy).not.toHaveBeenCalled();

    setItemSpy.mockRestore();
  });
});
