import type { JSX } from "@solidjs/web";
import type { Accessor, ParentProps, VoidProps } from "solid-js";
import {
  createContext,
  createSignal,
  merge,
  omit,
  onCleanup,
  onFlush,
  untrack,
  useContext,
} from "solid-js";
import { cn } from "../../helpers/cn.ts";
import type { ResizerProps } from "../atoms/Resizer.tsx";
import { Resizer } from "../atoms/Resizer.tsx";
import { SafeAreaContainer } from "../atoms/SafeAreaContainer.tsx";

const DEFAULT_EDITOR_SIZE_PERCENT = 50;
const MIN_EDITOR_SIZE_PERCENT = 10;
const MAX_EDITOR_SIZE_PERCENT = 90;
const DESKTOP_BREAKPOINT_PX = 768;

function clampEditorSize(size: number): number {
  return Math.max(
    MIN_EDITOR_SIZE_PERCENT,
    Math.min(MAX_EDITOR_SIZE_PERCENT, size)
  );
}

/* ---------- Context ---------- */

type WorkspacePane = "editor" | "console";

interface WorkspaceLayoutContextValue {
  activePane: Accessor<WorkspacePane>;
  editorSize: Accessor<number>;
  resizeByDelta: (deltaX: number) => void;
  setActivePane: (pane: WorkspacePane) => void;
  setContainerElement: (el: HTMLElement | undefined) => void;
}

const WorkspaceLayoutContext = createContext<WorkspaceLayoutContextValue>();

interface ConsoleScrollContextValue {
  isActive: Accessor<boolean>;
  setAutoTailPinned: (isPinned: boolean) => void;
}

const ConsoleScrollContext = createContext<ConsoleScrollContextValue | null>(
  null
);

/**
 * Retrieves optional console scroll coordination state when rendered inside
 * `<WorkspaceLayout.Root>`. Returns `null` outside the layout.
 *
 * @public
 */
function useOptionalConsoleScroll(): ConsoleScrollContextValue | null {
  return useContext(ConsoleScrollContext);
}

/**
 * Retrieves the WorkspaceLayout context.
 * Throws `ContextNotFoundError` when called outside `<WorkspaceLayout.Root>`.
 *
 * @public
 */
function useWorkspaceLayout(): WorkspaceLayoutContextValue {
  return useContext(WorkspaceLayoutContext);
}

/* ---------- Root ---------- */

interface WorkspaceLayoutRootProps
  extends Omit<JSX.HTMLAttributes<HTMLDivElement>, "children"> {
  class?: string;
  /** Initial editor width percentage on desktop viewports. Default is 50. */
  defaultEditorSize?: number;
}

/**
 * Root container for the workspace layout.
 * Owns `editorSize` and container measurement while providing context to compound subcomponents.
 */
function WorkspaceLayoutRoot(rawProps: ParentProps<WorkspaceLayoutRootProps>) {
  const props = merge(
    { defaultEditorSize: DEFAULT_EDITOR_SIZE_PERCENT },
    rawProps
  );
  const rest = omit(props, "class", "children", "defaultEditorSize", "style");

  let containerElement: HTMLElement | undefined;
  let isConsoleAutoTailPinned = false;
  const [activePane, setActivePane] = createSignal<WorkspacePane>("editor");
  const paneScrollY: Record<WorkspacePane, number> = {
    console: 0,
    editor: 0,
  };
  const [editorSize, setEditorSize] = createSignal<number>(
    untrack(() => clampEditorSize(props.defaultEditorSize))
  );

  function selectActivePane(nextPane: WorkspacePane) {
    const currentPane = untrack(activePane);
    if (currentPane === nextPane) {
      return;
    }

    if (
      typeof window !== "undefined" &&
      window.innerWidth < DESKTOP_BREAKPOINT_PX
    ) {
      paneScrollY[currentPane] = window.scrollY;
      setActivePane(nextPane);
      // Let VirtualList pin to the latest Output row when auto-tail is active.
      if (nextPane === "console" && isConsoleAutoTailPinned) {
        return;
      }
      const targetScrollY = paneScrollY[nextPane];
      onFlush(() => {
        window.scrollTo(0, targetScrollY);
      });
      return;
    }

    setActivePane(nextPane);
  }

  function setContainerElement(el: HTMLElement | undefined) {
    containerElement = el;
  }

  function resizeByDelta(deltaX: number) {
    if (!containerElement || window.innerWidth < DESKTOP_BREAKPOINT_PX) {
      return;
    }

    const containerWidth = containerElement.clientWidth;
    if (containerWidth <= 0) {
      return;
    }

    const deltaPercentage = (deltaX / containerWidth) * 100;
    setEditorSize((prev) => clampEditorSize(prev + deltaPercentage));
  }

  const rootStyle = (): JSX.CSSProperties | string => {
    const editorSizeValue = `${editorSize()}%`;
    if (typeof props.style === "string") {
      return `${props.style};--editor-size:${editorSizeValue}`;
    }
    return {
      ...props.style,
      "--editor-size": editorSizeValue,
    };
  };

  return (
    <WorkspaceLayoutContext
      value={{
        activePane,
        editorSize,
        resizeByDelta,
        setActivePane: selectActivePane,
        setContainerElement,
      }}
    >
      <ConsoleScrollContext
        value={{
          isActive: () => activePane() === "console",
          setAutoTailPinned: (isPinned) => {
            isConsoleAutoTailPinned = isPinned;
          },
        }}
      >
        <div
          class={cn(
            "bg-background flex min-h-dvh w-screen flex-col md:h-dvh md:overflow-hidden",
            props.class
          )}
          style={rootStyle()}
          {...rest}
        >
          <SafeAreaContainer class="md:pb-safearea-b flex flex-1 flex-col pb-0 md:overflow-hidden">
            {props.children}
          </SafeAreaContainer>
        </div>
      </ConsoleScrollContext>
    </WorkspaceLayoutContext>
  );
}

/* ---------- Header ---------- */

interface WorkspaceLayoutHeaderProps
  extends Omit<JSX.HTMLAttributes<HTMLDivElement>, "children"> {
  class?: string;
}

/** Top header slot inside `<WorkspaceLayout.Root>`. */
function WorkspaceLayoutHeader(props: ParentProps<WorkspaceLayoutHeaderProps>) {
  useWorkspaceLayout();
  const rest = omit(props, "class", "children");

  return (
    <div
      class={cn("relative z-20 hidden shrink-0 md:block", props.class)}
      {...rest}
    >
      {props.children}
    </div>
  );
}

/* ---------- Main ---------- */

interface WorkspaceLayoutMainProps
  extends Omit<JSX.HTMLAttributes<HTMLElement>, "children"> {
  class?: string;
}

/** Main split container measuring width for desktop pane resizing. */
function WorkspaceLayoutMain(props: ParentProps<WorkspaceLayoutMainProps>) {
  const { setContainerElement } = useWorkspaceLayout();
  const rest = omit(props, "class", "children", "ref");

  onCleanup(() => {
    setContainerElement(undefined);
  });

  return (
    <main
      class={cn(
        "relative z-0 flex flex-1 flex-col md:flex-row md:overflow-hidden",
        props.class
      )}
      ref={[setContainerElement, props.ref]}
      {...rest}
    >
      {props.children}
    </main>
  );
}

/* ---------- Editor ---------- */

interface WorkspaceLayoutEditorProps
  extends Omit<JSX.HTMLAttributes<HTMLDivElement>, "children"> {
  class?: string;
}

/** Primary editor pane inside `<WorkspaceLayout.Main>`. */
function WorkspaceLayoutEditor(props: ParentProps<WorkspaceLayoutEditorProps>) {
  const { activePane } = useWorkspaceLayout();
  const rest = omit(props, "class", "children");
  const isActive = () => activePane() === "editor";

  return (
    <div
      class={cn(
        "flex-1 flex-col transition-none md:h-auto md:flex-none md:basis-(--editor-size) md:overflow-hidden",
        isActive() ? "flex" : "hidden md:flex",
        props.class
      )}
      data-active={isActive() ? "true" : "false"}
      {...rest}
    >
      {props.children}
    </div>
  );
}

/* ---------- Resizer ---------- */

type WorkspaceLayoutResizerProps = VoidProps<ResizerProps>;

/** Desktop drag handle connecting pointer deltas to `WorkspaceLayout.Root`. */
function WorkspaceLayoutResizer(props: WorkspaceLayoutResizerProps) {
  const { resizeByDelta } = useWorkspaceLayout();
  const rest = omit(props, "class", "onResizeDelta");

  function handleResizeDelta(deltaX: number) {
    resizeByDelta(deltaX);
    props.onResizeDelta?.(deltaX);
  }

  return (
    <Resizer
      class={cn("hidden md:block", props.class)}
      onResizeDelta={handleResizeDelta}
      {...rest}
    />
  );
}

/* ---------- Console ---------- */

interface WorkspaceLayoutConsoleProps
  extends Omit<JSX.HTMLAttributes<HTMLDivElement>, "children"> {
  class?: string;
}

/** Output console pane inside `<WorkspaceLayout.Main>`. */
function WorkspaceLayoutConsole(
  props: ParentProps<WorkspaceLayoutConsoleProps>
) {
  const { activePane } = useWorkspaceLayout();
  const rest = omit(props, "class", "children");
  const isActive = () => activePane() === "console";

  return (
    <div
      class={cn(
        "flex-1 flex-col transition-none md:h-auto md:flex-none md:basis-[calc(100%-var(--editor-size)-1px)] md:overflow-hidden",
        isActive() ? "flex" : "hidden md:flex",
        props.class
      )}
      data-active={isActive() ? "true" : "false"}
      {...rest}
    >
      {props.children}
    </div>
  );
}

/* ---------- StatusBar ---------- */

interface WorkspaceLayoutStatusBarProps
  extends Omit<JSX.HTMLAttributes<HTMLDivElement>, "children"> {
  class?: string;
}

/** Bottom status bar slot inside `<WorkspaceLayout.Root>`. */
function WorkspaceLayoutStatusBar(
  props: ParentProps<WorkspaceLayoutStatusBarProps>
) {
  useWorkspaceLayout();
  const rest = omit(props, "class", "children");

  return (
    <div
      class={cn("relative z-20 hidden shrink-0 md:block", props.class)}
      {...rest}
    >
      {props.children}
    </div>
  );
}

/* ---------- MobileBar ---------- */

interface WorkspaceLayoutMobileBarProps
  extends Omit<JSX.HTMLAttributes<HTMLDivElement>, "children"> {
  class?: string;
}

/** Bottom floating action bar slot rendered only below the `md` breakpoint. */
function WorkspaceLayoutMobileBar(
  props: ParentProps<WorkspaceLayoutMobileBarProps>
) {
  useWorkspaceLayout();
  const rest = omit(props, "class", "children");

  return (
    <div class={cn("md:hidden", props.class)} {...rest}>
      {props.children}
    </div>
  );
}

/* ---------- Unified Namespace ---------- */

/**
 * Main layout template coordinating Header, Main, Editor, Resizer, Console, StatusBar, and MobileBar.
 * Handles responsive resizer logic between the Editor and Console panes via CSS and context state.
 *
 * @public
 */
const WorkspaceLayout = {
  Console: WorkspaceLayoutConsole,
  Editor: WorkspaceLayoutEditor,
  Header: WorkspaceLayoutHeader,
  Main: WorkspaceLayoutMain,
  MobileBar: WorkspaceLayoutMobileBar,
  Resizer: WorkspaceLayoutResizer,
  Root: WorkspaceLayoutRoot,
  StatusBar: WorkspaceLayoutStatusBar,
};

/** @public */
export {
  DESKTOP_BREAKPOINT_PX,
  useOptionalConsoleScroll,
  useWorkspaceLayout,
  WorkspaceLayout,
  type WorkspaceLayoutConsoleProps,
  type WorkspaceLayoutContextValue,
  type WorkspaceLayoutEditorProps,
  type WorkspaceLayoutHeaderProps,
  type WorkspaceLayoutMainProps,
  type WorkspaceLayoutMobileBarProps,
  type WorkspaceLayoutResizerProps,
  type WorkspaceLayoutRootProps,
  type WorkspaceLayoutStatusBarProps,
  type WorkspacePane,
};
