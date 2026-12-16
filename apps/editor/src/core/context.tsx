import type { ParentProps } from "solid-js";
import { createContext, onCleanup, onSettled, useContext } from "solid-js";
import { createBrowserFileIoAdapter } from "./adapters/file-io.ts";
import { createLocalStorageAdapter } from "./adapters/local-storage.ts";
import { createBrowserUrlPersistenceAdapter } from "./adapters/url-persistence.ts";
import type { EditorCore } from "./editor-core.ts";
import { createEditorCore } from "./editor-core.ts";
import { parseKeyCombo } from "./shortcuts/registry.ts";

const EditorContext = createContext<EditorCore>();

/**
 * SolidJS provider that creates the `EditorCore` and makes it
 * available to all descendants. Adapters (localStorage, URL) are
 * instantiated here — this is the boundary between pure business
 * logic and the browser environment.
 */
export function EditorProvider(props: ParentProps) {
  const core = createEditorCore({
    fileIo: createBrowserFileIoAdapter(),
    persistence: createLocalStorageAdapter(),
    urlPersistence: createBrowserUrlPersistenceAdapter(),
  });

  onSettled(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const combo = parseKeyCombo(e);
      const binding = core.shortcuts.matchShortcut(combo, core);

      if (binding) {
        e.preventDefault();
        e.stopPropagation();
        binding.execute(core);
      }
    };

    const handlePageUnload = () => {
      core.session.flushUrlPersistence();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        core.session.flushUrlPersistence();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("pagehide", handlePageUnload);
    window.addEventListener("beforeunload", handlePageUnload);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("pagehide", handlePageUnload);
      window.removeEventListener("beforeunload", handlePageUnload);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  });

  onCleanup(() => core.dispose());

  return <EditorContext value={core}>{props.children}</EditorContext>;
}

/**
 * Retrieves the `EditorCore` from the nearest `EditorProvider`.
 * Throws `ContextNotFoundError` when called outside `<EditorProvider>`.
 */
export function useEditor(): EditorCore {
  return useContext(EditorContext);
}
