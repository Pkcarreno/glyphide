import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import App from "./App.tsx";

vi.mock("./core/context", () => ({
  useEditor: () => ({
    commands: {
      downloadBufferToFile: vi.fn(),
      grantTrust: vi.fn(),
      interruptExecution: vi.fn(),
      loadFile: vi.fn(),
      openShare: vi.fn(),
      resetProjectState: vi.fn(),
      retryEngineInit: vi.fn(),
      runCode: vi.fn(),
      runState: () => 0,
      selectEngine: vi.fn(),
      updateBuffer: vi.fn(),
    },
    engine: {
      activeEngineId: () => "quickjs",
      activeInitParams: () => ({}),
      activeLanguage: () => "javascript",
      engine: () => ({
        capabilities: {
          id: "quickjs",
          isInterruptible: true,
          isStateful: true,
          supportedLanguages: ["javascript"],
        },
        engineId: "quickjs",
        initParams: { language: "javascript" },
        language: "javascript",
      }),
      executionState: () => 0,
      isBlocked: () => false,
      isDirty: () => false,
      isRunning: () => false,
      updateEngineConfig: vi.fn(),
    },
    engineRegistry: {
      getDefinition: () => ({ paramDescriptors: [] }),
    },
    notifications: {
      activeToasts: () => [],
      dismissToast: vi.fn(),
      items: () => [],
      unreadCount: () => 0,
    },
    output: {
      clearEntries: vi.fn(),
      entries: () => [],
      getGeneration: () => 0,
      getRowId: () => -1,
      getRowRepeatCount: () => 0,
      getRowTypeCode: () => -1,
      pageReadyVersion: () => 0,
      readRow: () => undefined,
      rowCount: () => 0,
      stats: () => ({
        evictedEntries: 0,
        maxMemoryBytes: 64 * 1024 * 1024,
        retainedEntries: 0,
        usedBytes: 0,
      }),
      version: () => 0,
    },
    overlays: {
      close: vi.fn(),
      isOpen: () => false,
      open: vi.fn(),
      toggle: vi.fn(),
    },
    pwa: { applyUpdate: vi.fn(), updateAvailable: () => false },
    session: {
      code: () => "",
      cursorPosition: () => ({
        column: 1,
        line: 1,
        selectionLength: 0,
        selectionLines: 0,
      }),
      displayName: () => "TEST_PROJECT",
      flushUrlPersistence: vi.fn(),
      isTrustRequired: () => false,
      isUrlShareable: () => true,
      projectName: () => "TEST_PROJECT",
      setCursorPosition: vi.fn(),
      setProjectName: vi.fn(),
    },
    settings: {
      resolvedTheme: () => "light",
      settings: {
        bufferFontSize: 15,
        bufferLineHeight: 1.3,
        isAutoRunEnabled: false,
        isClearOnRunEnabled: true,
        isWordWrapEnabled: false,
        theme: "system",
        uiFontSize: 14,
      },
    },
    shortcuts: {
      getBinding: () => undefined,
    },
  }),
}));

vi.mock("./components/atoms/CodeField/CodeField.tsx", () => ({
  CodeField: () => <div data-testid="code-field-stub" />,
}));

const TEST_PROJECT_REGEX = /TEST_PROJECT/u;

describe("App", () => {
  it("renders the EditorPage component", () => {
    const { getByText } = render(() => <App />);
    expect(getByText(TEST_PROJECT_REGEX)).toBeTruthy();
  });

  it("renders the CodeField stub instead of instantiating CodeMirror", () => {
    const { getByTestId } = render(() => <App />);
    expect(getByTestId("code-field-stub")).toBeTruthy();
  });
});
