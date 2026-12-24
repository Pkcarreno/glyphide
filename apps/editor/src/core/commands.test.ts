import { flush, isPending } from "solid-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorCommandsDeps } from "./commands.ts";
import { createEditorCommands } from "./commands.ts";
import type { EngineModel } from "./models/engine.ts";
import type { NotificationModel } from "./models/notifications.ts";
import type { OutputModel } from "./models/output.ts";
import type { OverlayModel } from "./models/overlay.ts";
import type { WorkspaceSession } from "./models/session.ts";
import type { SettingsModel } from "./models/settings.ts";
import { DEFAULT_SETTINGS } from "./models/settings.ts";
import type { FileIoPort } from "./ports/file-io.ts";

describe("createEditorCommands", () => {
  let mockEngine: EngineModel;
  let mockFileIo: FileIoPort;
  let mockNotifications: NotificationModel;
  let mockOutput: OutputModel;
  let mockOverlays: OverlayModel;
  let mockSession: WorkspaceSession;
  let mockSettings: SettingsModel;
  let deps: EditorCommandsDeps;

  beforeEach(() => {
    mockEngine = {
      activeCapabilities: vi.fn(),
      activeEngineId: vi.fn(() => "quickjs"),
      activeInitParams: vi.fn(() => null),
      activeLanguage: vi.fn(() => "javascript"),
      dispose: vi.fn(),
      engine: vi.fn(() => null),
      executeCode: vi.fn().mockResolvedValue(undefined),
      executionState: vi.fn(() => 0),
      interruptExecution: vi.fn().mockResolvedValue(undefined),
      isBlocked: vi.fn(() => false),
      isDirty: vi.fn(() => false),
      isRunning: vi.fn(() => false),
      retryInit: vi.fn().mockResolvedValue(undefined),
      selectEngineEntry: vi.fn(),
      updateEngineConfig: vi.fn(),
    } as unknown as EngineModel;

    mockFileIo = {
      readFile: vi.fn(),
      readFileFromFile: vi.fn(),
      writeFile: vi.fn().mockResolvedValue(undefined),
    };

    mockNotifications = {
      activeToasts: vi.fn(() => []),
      dismissToast: vi.fn(),
      dispatchNotification: vi.fn(),
      dispose: vi.fn(),
    };

    mockOutput = {
      appendBatch: vi.fn(),
      appendEntry: vi.fn(),
      clearEntries: vi.fn(),
      dispose: vi.fn(),
      entries: vi.fn(() => []),
      getGeneration: vi.fn(() => 0),
      getRowId: vi.fn(() => -1),
      getRowRepeatCount: vi.fn(() => 0),
      getRowTypeCode: vi.fn(() => -1),
      pageReadyVersion: vi.fn(() => 0),
      readRow: vi.fn(() => undefined),
      rowCount: vi.fn(() => 0),
      setMaxMemoryBytes: vi.fn(),
      stats: vi.fn(() => ({
        evictedEntries: 0,
        maxMemoryBytes: 64 * 1024 * 1024,
        retainedEntries: 0,
        usedBytes: 0,
      })),
      version: vi.fn(() => 0),
    };

    mockOverlays = {
      close: vi.fn(),
      closeAll: vi.fn(),
      hasActiveOverlays: vi.fn(() => false),
      isOpen: vi.fn(() => false),
      open: vi.fn(),
      toggle: vi.fn(),
    };

    mockSession = {
      activeEngineId: vi.fn(() => "quickjs" as const),
      activeLanguage: vi.fn(() => "javascript"),
      code: vi.fn(() => "console.log('hi');"),
      cursorPosition: vi.fn(),
      displayName: vi.fn(() => "Test Project"),
      dispose: vi.fn(),
      flushUrlPersistence: vi.fn(),
      grantTrust: vi.fn(),
      isShowingDefaultCode: vi.fn(() => false),
      isTrustRequired: vi.fn(() => false),
      isUrlShareable: vi.fn(() => true),
      loadFile: vi.fn(),
      markTrustRequired: vi.fn(),
      projectName: vi.fn(() => "my-script"),
      reset: vi.fn(),
      selectEngine: vi.fn(),
      setCode: vi.fn(),
      setCursorPosition: vi.fn(),
      setProjectName: vi.fn(),
      setShareableState: vi.fn(),
      sharedCode: vi.fn(() => null),
    } as unknown as WorkspaceSession;

    mockSettings = {
      dispose: vi.fn(),
      isModified: vi.fn(() => false),
      resetSetting: vi.fn(),
      resolvedTheme: vi.fn(() => "light" as const),
      settings: {
        ...DEFAULT_SETTINGS,
        autoRunDelay: 300,
        isAutoRunEnabled: false,
      },
      updateSettings: vi.fn(),
    };

    deps = {
      engine: mockEngine,
      fileIo: mockFileIo,
      notifications: mockNotifications,
      output: mockOutput,
      overlays: mockOverlays,
      session: mockSession,
      settings: mockSettings,
    };
  });

  describe("runCode", () => {
    it("opens trust-required overlay when trust is required and does not execute", async () => {
      vi.mocked(mockSession.isTrustRequired).mockReturnValue(true);
      const commands = createEditorCommands(deps);

      await commands.runCode();

      expect(mockOverlays.open).toHaveBeenCalledWith("trust-required");
      expect(mockEngine.executeCode).not.toHaveBeenCalled();
    });

    it("executes code when trust is not required", async () => {
      vi.mocked(mockSession.isTrustRequired).mockReturnValue(false);
      const commands = createEditorCommands(deps);

      await commands.runCode();

      expect(mockEngine.executeCode).toHaveBeenCalled();
      expect(mockOverlays.open).not.toHaveBeenCalled();
    });

    it("holds runState inside the action transaction while executeCode is pending", async () => {
      let resolveExecution!: () => void;
      vi.mocked(mockEngine.executeCode).mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            resolveExecution = resolve;
          })
      );
      const commands = createEditorCommands(deps);

      expect(isPending(() => commands.runState())).toBe(false);

      const runPromise = commands.runCode();
      flush();
      expect(isPending(() => commands.runState())).toBe(true);

      resolveExecution();
      await runPromise;
      flush();

      expect(isPending(() => commands.runState())).toBe(false);
    });
  });

  describe("interruptExecution", () => {
    it("delegates to engine.interruptExecution", () => {
      const commands = createEditorCommands(deps);

      commands.interruptExecution();

      expect(mockEngine.interruptExecution).toHaveBeenCalled();
    });
  });

  describe("selectEngine", () => {
    it("opens trust-required when trust is required", () => {
      vi.mocked(mockSession.isTrustRequired).mockReturnValue(true);
      const commands = createEditorCommands(deps);

      commands.selectEngine("quickjs", "javascript");

      expect(mockOverlays.open).toHaveBeenCalledWith("trust-required");
      expect(mockSession.selectEngine).not.toHaveBeenCalled();
    });

    it("selects engine in session when trusted", () => {
      const commands = createEditorCommands(deps);

      commands.selectEngine("quickjs", "javascript");

      expect(mockSession.selectEngine).toHaveBeenCalledWith(
        "quickjs",
        "javascript"
      );
      expect(mockOutput.clearEntries).not.toHaveBeenCalled();
    });

    it("clears output without terminating old engine when switching to a different engine or language", () => {
      const commands = createEditorCommands(deps);

      commands.selectEngine("micropython", "python");

      expect(mockOutput.clearEntries).toHaveBeenCalled();
      expect(mockSession.selectEngine).toHaveBeenCalledWith(
        "micropython",
        "python"
      );
    });
  });

  describe("retryEngineInit", () => {
    it("opens trust-required overlay when trust is required", () => {
      vi.mocked(mockSession.isTrustRequired).mockReturnValue(true);
      const commands = createEditorCommands(deps);

      commands.retryEngineInit();

      expect(mockOverlays.open).toHaveBeenCalledWith("trust-required");
      expect(mockEngine.retryInit).not.toHaveBeenCalled();
    });

    it("retries init when trusted", () => {
      const commands = createEditorCommands(deps);

      commands.retryEngineInit();

      expect(mockEngine.retryInit).toHaveBeenCalled();
    });
  });

  describe("grantTrust", () => {
    it("grants trust and closes overlay", () => {
      const commands = createEditorCommands(deps);

      commands.grantTrust();

      expect(mockSession.grantTrust).toHaveBeenCalled();
      expect(mockOverlays.close).toHaveBeenCalledWith("trust-required");
    });
  });

  describe("openShare", () => {
    it("flushes pending URL persistence before opening the share overlay", () => {
      const commands = createEditorCommands(deps);

      commands.openShare();

      expect(mockSession.flushUrlPersistence).toHaveBeenCalledOnce();
      expect(mockOverlays.open).toHaveBeenCalledWith("share");
      expect(
        vi.mocked(mockSession.flushUrlPersistence).mock.invocationCallOrder[0]
      ).toBeLessThan(vi.mocked(mockOverlays.open).mock.invocationCallOrder[0]);
    });
  });

  describe("resetProjectState", () => {
    it("resets session, clears output, closes overlay, and retries engine init", () => {
      const commands = createEditorCommands(deps);

      commands.resetProjectState();

      expect(mockSession.reset).toHaveBeenCalled();
      expect(mockOutput.clearEntries).toHaveBeenCalled();
      expect(mockOverlays.close).toHaveBeenCalledWith("trust-required");
      expect(mockEngine.retryInit).toHaveBeenCalled();
    });
  });

  describe("loadFile", () => {
    it("loads file into session and opens trust overlay", () => {
      const commands = createEditorCommands(deps);

      commands.loadFile({
        content: "print('hello')",
        engineId: "micropython",
        language: "python",
        name: "test.py",
      });

      expect(mockSession.loadFile).toHaveBeenCalledWith({
        content: "print('hello')",
        engineId: "micropython",
        language: "python",
        name: "test.py",
      });
      expect(mockOverlays.open).toHaveBeenCalledWith("trust-required");
    });
  });

  describe("updateBuffer", () => {
    it("updates code in session", () => {
      const commands = createEditorCommands(deps);

      commands.updateBuffer("new code");

      expect(mockSession.setCode).toHaveBeenCalledWith("new code", {
        source: "user",
      });
    });

    it("triggers auto-run after delay when auto-run is enabled", () => {
      vi.useFakeTimers();
      deps.settings.settings.isAutoRunEnabled = true;
      deps.settings.settings.autoRunDelay = 100;
      const commands = createEditorCommands(deps);

      commands.updateBuffer("new code");
      expect(mockEngine.executeCode).not.toHaveBeenCalled();

      vi.advanceTimersByTime(100);
      expect(mockEngine.executeCode).toHaveBeenCalled();

      commands.dispose();
      vi.useRealTimers();
    });
  });

  describe("downloadBufferToFile", () => {
    it("writes buffer with appropriate language extension", async () => {
      vi.mocked(mockSession.code).mockReturnValue("console.log('hi');");
      vi.mocked(mockSession.projectName).mockReturnValue("app");
      vi.mocked(mockSession.activeLanguage).mockReturnValue("javascript");
      const commands = createEditorCommands(deps);

      await commands.downloadBufferToFile();

      expect(mockFileIo.writeFile).toHaveBeenCalledWith(
        "app.js",
        "console.log('hi');"
      );
    });

    it("dispatches error notification on write failure", async () => {
      vi.mocked(mockFileIo.writeFile).mockRejectedValue(new Error("Disk full"));
      const commands = createEditorCommands(deps);

      await commands.downloadBufferToFile();

      expect(mockNotifications.dispatchNotification).toHaveBeenCalledWith({
        description: "Disk full",
        title: "Download failed",
        type: "error",
      });
    });
  });
});
