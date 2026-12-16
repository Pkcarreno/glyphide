import type { Accessor } from "solid-js";
import { action, createSignal } from "solid-js";
import type { EngineId } from "./engine/registry.ts";
import type { EngineModel } from "./models/engine.ts";
import type { NotificationModel } from "./models/notifications.ts";
import type { OutputModel } from "./models/output.ts";
import type { OverlayModel } from "./models/overlay.ts";
import type { WorkspaceSession } from "./models/session.ts";
import type { SettingsModel } from "./models/settings.ts";
import type { FileIoPort } from "./ports/file-io.ts";

/** Dependencies required to construct editor commands. */
export interface EditorCommandsDeps {
  engine: EngineModel;
  fileIo: FileIoPort;
  notifications: NotificationModel;
  output: OutputModel;
  overlays: OverlayModel;
  session: WorkspaceSession;
  settings: SettingsModel;
}

/**
 * Payload for loading a file from disk.
 * @public
 */
export interface LoadFilePayload {
  content: string;
  engineId: EngineId;
  language: string;
  name: string;
}

/**
 * Orchestrating domain commands for the editor.
 * Encapsulates cross-model coordination and asynchronous side effects.
 */
export interface EditorCommands {
  /** Cleans up resources such as pending auto-run timers. */
  dispose: () => void;
  /** Saves the current buffer to a local file using the file IO adapter. */
  downloadBufferToFile: () => Promise<void>;
  /** Grants trust to the current session and unblocks execution. */
  grantTrust: () => void;
  /** Cancels any active code execution in the engine. */
  interruptExecution: () => void;
  /** Loads an external file into the session and requests user trust. */
  loadFile: (payload: LoadFilePayload) => void;
  /** Flushes pending URL persistence and opens the share dialog. */
  openShare: () => void;
  /** Resets project session, output, and reinitializes the engine. */
  resetProjectState: () => void;
  /** Retries engine initialization, prompting for trust if required. */
  retryEngineInit: () => void;
  /** Executes the buffer code, prompting for trust if required. */
  runCode: () => Promise<void>;
  /**
   * Held transaction marker for `runCode`.
   * Probe with `isPending(() => commands.runState())` to track active execution commands.
   */
  runState: Accessor<number>;
  /** Switches the active engine and language, reinitializing the runner. */
  selectEngine: (engineId: EngineId, language: string) => void;
  /** Updates the buffer code and schedules debounced auto-run if enabled. */
  updateBuffer: (content: string) => void;
}

/** Maps an engine language to the file extension used for download. */
function languageToExtension(language: string): string {
  switch (language) {
    case "javascript":
    case "typescript":
      return ".js";
    case "python":
      return ".py";
    default:
      return ".txt";
  }
}

/** Creates the orchestrated editor commands. */
export function createEditorCommands(deps: EditorCommandsDeps): EditorCommands {
  let autoRunTimer: ReturnType<typeof setTimeout> | undefined;
  const [runState, setRunState] = createSignal<number>(0);

  function clearAutoRunTimer(): void {
    if (autoRunTimer) {
      clearTimeout(autoRunTimer);
      autoRunTimer = undefined;
    }
  }

  const runCode = action(function* () {
    if (deps.session.isTrustRequired()) {
      deps.overlays.open("trust-required");
      return;
    }
    setRunState((state) => state + 1);
    yield deps.engine.executeCode();
  });

  function interruptExecution(): void {
    deps.engine.interruptExecution().catch(() => undefined);
  }

  function selectEngine(engineId: EngineId, language: string): void {
    if (deps.session.isTrustRequired()) {
      deps.overlays.open("trust-required");
      return;
    }
    clearAutoRunTimer();

    const isDifferent =
      engineId !== deps.session.activeEngineId() ||
      language !== deps.session.activeLanguage();

    if (isDifferent) {
      deps.output.clearEntries();
    }

    deps.session.selectEngine(engineId, language);
  }

  function retryEngineInit(): void {
    if (deps.session.isTrustRequired()) {
      deps.overlays.open("trust-required");
      return;
    }
    deps.engine.retryInit();
  }

  function updateBuffer(content: string): void {
    deps.session.setCode(content, { source: "user" });

    clearAutoRunTimer();

    if (
      deps.settings.settings.isAutoRunEnabled &&
      !deps.session.isTrustRequired()
    ) {
      autoRunTimer = setTimeout(() => {
        if (
          deps.settings.settings.isAutoRunEnabled &&
          !deps.engine.isBlocked() &&
          !deps.engine.isRunning()
        ) {
          deps.engine.executeCode().catch(() => undefined);
        }
      }, deps.settings.settings.autoRunDelay);
    }
  }

  function grantTrust(): void {
    deps.session.grantTrust();
    deps.overlays.close("trust-required");
  }

  function openShare(): void {
    deps.session.flushUrlPersistence();
    deps.overlays.open("share");
  }

  function resetProjectState(): void {
    deps.session.reset();
    deps.output.clearEntries();
    deps.overlays.close("trust-required");
    deps.engine.retryInit();
  }

  function loadFile(payload: LoadFilePayload): void {
    deps.session.loadFile({
      content: payload.content,
      engineId: payload.engineId,
      language: payload.language,
      name: payload.name,
    });
    deps.overlays.open("trust-required");
  }

  async function downloadBufferToFile(): Promise<void> {
    const content = deps.session.code();
    const baseName = deps.session.projectName();
    const extension = languageToExtension(deps.session.activeLanguage());
    const filename = `${baseName}${extension}`;

    try {
      await deps.fileIo.writeFile(filename, content);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      deps.notifications.dispatchNotification({
        description: message,
        title: "Download failed",
        type: "error",
      });
    }
  }

  function dispose(): void {
    clearAutoRunTimer();
  }

  return {
    dispose,
    downloadBufferToFile,
    grantTrust,
    interruptExecution,
    loadFile,
    openShare,
    resetProjectState,
    retryEngineInit,
    runCode,
    runState,
    selectEngine,
    updateBuffer,
  };
}
