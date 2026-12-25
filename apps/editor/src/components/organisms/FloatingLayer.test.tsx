import { cleanup, render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FloatingLayer } from "./FloatingLayer.tsx";

const [mockIsOpenSettings, setMockIsOpenSettings] = createSignal(false);
const [mockIsOpenEngineSettings, setMockIsOpenEngineSettings] =
  createSignal(false);
const [mockIsOpenTrustRequired, setMockIsOpenTrustRequired] =
  createSignal(false);

vi.mock("../../core/context", () => ({
  useEditor: () => ({
    commands: { grantTrust: vi.fn() },
    engine: {
      activeEngineId: () => "mock-engine",
      activeInitParams: () => ({ timeout: 1000 }),
      activeLanguage: () => "plaintext",
      engine: () => ({
        capabilities: {
          id: "mock-engine",
          isInterruptible: true,
          isStateful: true,
          supportedLanguages: ["plaintext"],
        },
        engineId: "mock-engine",
        initParams: { language: "plaintext", timeout: 1000 },
        language: "plaintext",
      }),
      executionState: () => 0,
      isBlocked: () => false,
      isDirty: () => false,
      isRunning: () => false,
      updateEngineConfig: vi.fn(),
    },
    engineRegistry: {
      getDefinition: () => ({
        defaultInitParams: {},
        paramDescriptors: [
          {
            inputProps: { max: 120, min: 1, step: 1 },
            inputType: "compact-number",
            isEditable: true,
            key: "timeout",
            label: "Timeout (s)",
            toModel: (val: unknown) => Number(val) * 1000,
            toView: (val: unknown) => Number(val) / 1000,
          },
        ],
      }),
    },
    notifications: {
      activeToasts: () => [],
      items: () => [],
      unreadCount: () => 0,
    },
    overlays: {
      close: vi.fn(),
      isOpen: (id: string) =>
        (id === "settings" && mockIsOpenSettings()) ||
        (id === "engine-settings" && mockIsOpenEngineSettings()) ||
        (id === "trust-required" && mockIsOpenTrustRequired()),
      open: vi.fn(),
    },
    session: {
      code: () => "",
      isTrustRequired: () => false,
      isUrlShareable: () => true,
      projectName: () => "TestProject",
    },
    settings: {
      isModified: () => false,
      resetSetting: vi.fn(),
      settings: {
        autoRunDelay: 750,
        bufferFontSize: 15,
        bufferLineHeight: 1.3,
        isAutoRunEnabled: true,
        isClearOnRunEnabled: true,
        isDefaultCodeEnabled: true,
        isWordWrapEnabled: false,
        theme: "system",
        uiFontSize: 16,
      },
      updateSettings: vi.fn(),
    },
  }),
}));

describe("FloatingLayer", () => {
  beforeEach(() => {
    setMockIsOpenSettings(false);
    setMockIsOpenEngineSettings(false);
    setMockIsOpenTrustRequired(false);
  });

  afterEach(() => {
    cleanup();
  });

  it("when rendered and all overlays are closed, no dialogs are in the DOM", () => {
    const { queryAllByRole } = render(() => <FloatingLayer />);
    expect(queryAllByRole("dialog")).toHaveLength(0);
  });

  it("when settings overlay is open, displays SettingsModal with Settings title", () => {
    setMockIsOpenSettings(true);
    const { getByRole, getByText } = render(() => <FloatingLayer />);
    expect(getByRole("dialog")).toBeTruthy();
    expect(getByText("Settings")).toBeTruthy();
  });

  it("when engine-settings overlay is open, displays EngineSettingsModal with Engine Settings title", () => {
    setMockIsOpenEngineSettings(true);
    const { getByRole, getByText } = render(() => <FloatingLayer />);
    expect(getByRole("dialog")).toBeTruthy();
    expect(getByText("Engine Settings")).toBeTruthy();
  });

  it("when trust-required overlay is open, displays TrustRequiredModal with Trust Required title", () => {
    setMockIsOpenTrustRequired(true);
    const { getByRole, getByText } = render(() => <FloatingLayer />);
    expect(getByRole("dialog")).toBeTruthy();
    expect(getByText("Trust Required")).toBeTruthy();
  });
});
