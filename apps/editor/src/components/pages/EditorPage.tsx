import type { VoidProps } from "solid-js";
import { createEffect } from "solid-js";
import { useEditor } from "../../core/context.tsx";
import { ConsolePane } from "../organisms/ConsolePane.tsx";
import { EditorPane } from "../organisms/EditorPane.tsx";
import { FloatingLayer } from "../organisms/FloatingLayer.tsx";
import { Header } from "../organisms/Header.tsx";
import { MobileActionBar } from "../organisms/MobileActionBar.tsx";
import { StatusBar } from "../organisms/StatusBar.tsx";
import { WorkspaceLayout } from "../templates/WorkspaceLayout.tsx";

/**
 * Main application page component.
 * Manages the top-level application state (settings modal, execution status)
 * and injects it into the WorkspaceLayout and Organisms.
 */
function EditorPage(_props: VoidProps) {
  const core = useEditor();

  createEffect(
    () => core.settings.resolvedTheme(),
    (resolvedTheme) => {
      document.documentElement.classList.toggle(
        "dark",
        resolvedTheme === "dark"
      );
    }
  );

  createEffect(
    () => {
      const { uiFontSize, bufferFontSize, bufferLineHeight } =
        core.settings.settings;
      return {
        bufferLineHeight,
        bufferScale: bufferFontSize / 15,
        uiScale: uiFontSize / 14,
      };
    },
    ({ uiScale, bufferScale, bufferLineHeight }) => {
      document.documentElement.style.setProperty(
        "--ui-scale",
        uiScale.toString()
      );
      document.documentElement.style.setProperty(
        "--buffer-scale",
        bufferScale.toString()
      );
      document.documentElement.style.setProperty(
        "--buffer-line-height",
        bufferLineHeight.toString()
      );
    }
  );

  createEffect(
    () => core.session.displayName(),
    (displayName) => {
      document.title = `${displayName} - Glyphide`;
    }
  );

  return (
    <>
      <WorkspaceLayout.Root>
        <WorkspaceLayout.Header>
          <Header />
        </WorkspaceLayout.Header>
        <WorkspaceLayout.Main>
          <WorkspaceLayout.Editor>
            <EditorPane />
          </WorkspaceLayout.Editor>
          <WorkspaceLayout.Resizer />
          <WorkspaceLayout.Console>
            <ConsolePane />
          </WorkspaceLayout.Console>
        </WorkspaceLayout.Main>
        <WorkspaceLayout.StatusBar>
          <StatusBar />
        </WorkspaceLayout.StatusBar>
        <WorkspaceLayout.MobileBar>
          <MobileActionBar />
        </WorkspaceLayout.MobileBar>
      </WorkspaceLayout.Root>
      <FloatingLayer />
    </>
  );
}

export default EditorPage;
