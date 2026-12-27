import { OutputTypeCode } from "@glyphide/rpc-protocol/output-batch";
import type { JSX } from "@solidjs/web";
import EllipsisVertical from "lucide-solid/icons/ellipsis-vertical";
import ExternalLink from "lucide-solid/icons/external-link";
import Play from "lucide-solid/icons/play";
import RefreshCcw from "lucide-solid/icons/refresh-ccw";
import RefreshCw from "lucide-solid/icons/refresh-cw";
import ShieldAlert from "lucide-solid/icons/shield-exclamation-point";
import Square from "lucide-solid/icons/square";
import Trash from "lucide-solid/icons/trash";
import type { Accessor, VoidProps } from "solid-js";
import {
  createEffect,
  createSignal,
  Errored,
  isPending,
  Loading,
  omit,
  onCleanup,
  onFlush,
  Show,
  untrack,
} from "solid-js";
import { useEditor } from "../../core/context.tsx";
import type { OutputModel } from "../../core/models/output.ts";
import { usePwaUpdate } from "../../core/pwa-registration.tsx";
import { cn } from "../../helpers/cn.ts";
import { createVirtualKeyboardOpen } from "../../helpers/create-virtual-keyboard-open.ts";
import { Button } from "../atoms/Button.tsx";
import { Dropdown } from "../atoms/Dropdown.tsx";
import { Icon } from "../atoms/Icon.tsx";
import { MobileContextBar } from "../molecules/MobileContextBar.tsx";
import type { WorkspacePane } from "../templates/WorkspaceLayout.tsx";
import {
  DESKTOP_BREAKPOINT_PX,
  useWorkspaceLayout,
} from "../templates/WorkspaceLayout.tsx";

type OutputIndicatorState = "none" | "unread" | "error";

type OutputIndicatorSource = Pick<
  OutputModel,
  | "getGeneration"
  | "getRowId"
  | "getRowRepeatCount"
  | "getRowTypeCode"
  | "rowCount"
  | "version"
>;

const MOBILE_MENU_ITEM_CLASS = "min-h-11 px-3 py-2.5";
const MOBILE_PRESS_FEEDBACK_CLASS =
  "ease-out-strong transition-[color,background-color,transform] duration-160 active:not-aria-[haspopup]:translate-y-0 active:scale-[0.97] motion-reduce:transition-colors motion-reduce:active:scale-100";
const MOBILE_PANE_TAB_CLASS =
  "focus-visible:ring-ring/50 ease-out-strong relative z-10 inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-2 font-sans text-xs leading-none transition-[color,opacity,transform] duration-160 outline-none select-none active:scale-[0.97] focus-visible:ring-3 motion-reduce:transition-[color,opacity] motion-reduce:active:scale-100";

function isBelowDesktopBreakpoint(): boolean {
  return (
    typeof window !== "undefined" && window.innerWidth < DESKTOP_BREAKPOINT_PX
  );
}

function createIsMobileViewport(): Accessor<boolean> {
  const [isMobile, setIsMobile] = createSignal(isBelowDesktopBreakpoint());

  if (typeof window !== "undefined") {
    const handleResize = () => {
      setIsMobile(isBelowDesktopBreakpoint());
    };
    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia(`(min-width: ${DESKTOP_BREAKPOINT_PX}px)`)
        : null;

    window.addEventListener("resize", handleResize);
    if (
      mediaQuery &&
      typeof mediaQuery.addEventListener === "function" &&
      typeof mediaQuery.removeEventListener === "function"
    ) {
      mediaQuery.addEventListener("change", handleResize);
    }

    onCleanup(() => {
      window.removeEventListener("resize", handleResize);
      if (mediaQuery && typeof mediaQuery.removeEventListener === "function") {
        mediaQuery.removeEventListener("change", handleResize);
      }
    });
  }

  return isMobile;
}

function isErrorTypeCode(typeCode: number): boolean {
  return (
    typeCode === OutputTypeCode.Error || typeCode === OutputTypeCode.Stderr
  );
}

function findFirstIndexAfterRowId(
  output: OutputIndicatorSource,
  count: number,
  afterRowId: number
): number {
  let low = 0;
  let high = count;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (output.getRowId(mid) <= afterRowId) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

function resolveScanStartIndex(
  output: OutputIndicatorSource,
  count: number,
  scanFromRowId: number
): number {
  if (scanFromRowId < 0) {
    return 0;
  }
  const headRowId = output.getRowId(0);
  const tailRowId = output.getRowId(count - 1);
  const isContiguous =
    headRowId >= 0 &&
    tailRowId >= headRowId &&
    tailRowId - headRowId === count - 1;
  if (isContiguous) {
    return Math.max(0, scanFromRowId + 1 - headRowId);
  }
  return findFirstIndexAfterRowId(output, count, scanFromRowId);
}

interface IndicatorScanInput {
  count: number;
  hasGenerationChanged: boolean;
  lastTailRepeatCount: number;
  previousIndicator: OutputIndicatorState;
  scanFromRowId: number;
}

function resolveNextIndicator(
  output: OutputIndicatorSource,
  input: IndicatorScanInput
): OutputIndicatorState {
  const {
    count,
    hasGenerationChanged,
    lastTailRepeatCount,
    previousIndicator,
    scanFromRowId,
  } = input;
  const startIndex = resolveScanStartIndex(output, count, scanFromRowId);
  let nextIndicator: OutputIndicatorState = hasGenerationChanged
    ? "none"
    : previousIndicator;

  function applyTypeCode(typeCode: number): boolean {
    if (isErrorTypeCode(typeCode)) {
      nextIndicator = "error";
      return true;
    }
    if (nextIndicator === "none") {
      nextIndicator = "unread";
    }
    return false;
  }

  for (let index = startIndex; index < count; index += 1) {
    if (applyTypeCode(output.getRowTypeCode(index))) {
      return "error";
    }
  }

  // Detect duplicate Output Entries folded into the tail Output Row without increasing rowCount.
  const tailIndex = count - 1;
  const tailRowId = output.getRowId(tailIndex);
  const tailRepeatCount = output.getRowRepeatCount(tailIndex);
  if (
    !hasGenerationChanged &&
    tailRowId === scanFromRowId &&
    tailRepeatCount > lastTailRepeatCount
  ) {
    applyTypeCode(output.getRowTypeCode(tailIndex));
  }

  return nextIndicator;
}

function createOutputUnreadIndicator(
  output: OutputIndicatorSource,
  activePane: Accessor<WorkspacePane>
): Accessor<OutputIndicatorState> {
  const [indicator, setIndicator] = createSignal<OutputIndicatorState>("none");

  let isInitialized = false;
  let lastGeneration = -1;
  let lastVersion = -1;
  let lastSeenRowId = -1;
  let lastTailRepeatCount = 0;

  function syncCursor(generation: number, version: number, count: number) {
    lastGeneration = generation;
    lastVersion = version;
    if (count > 0) {
      lastSeenRowId = output.getRowId(count - 1);
      lastTailRepeatCount = output.getRowRepeatCount(count - 1);
    } else {
      lastSeenRowId = -1;
      lastTailRepeatCount = 0;
    }
  }

  createEffect(
    () => ({
      count: output.rowCount(),
      pane: activePane(),
      version: output.version(),
    }),
    ({ count, pane, version }) => {
      const generation = output.getGeneration();

      if (!isInitialized) {
        isInitialized = true;
        syncCursor(generation, version, count);
        return;
      }

      if (pane === "console" || count === 0) {
        syncCursor(generation, version, count);
        setIndicator("none");
        return;
      }

      if (version === lastVersion && generation === lastGeneration) {
        return;
      }

      const hasGenerationChanged = generation !== lastGeneration;
      const scanFromRowId = hasGenerationChanged ? -1 : lastSeenRowId;
      const nextIndicator = resolveNextIndicator(output, {
        count,
        hasGenerationChanged,
        lastTailRepeatCount,
        previousIndicator: untrack(indicator),
        scanFromRowId,
      });

      syncCursor(generation, version, count);
      setIndicator(nextIndicator);
    }
  );

  return indicator;
}

function MobilePaneSwitcher(
  props: VoidProps<{ outputIndicator: OutputIndicatorState }>
) {
  const layout = useWorkspaceLayout();
  const isConsoleActive = () => layout.activePane() === "console";
  const isCodeActive = () => !isConsoleActive();
  let codeTabRef: HTMLButtonElement | undefined;
  let outputTabRef: HTMLButtonElement | undefined;

  function handleTabKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const nextPane = isConsoleActive() ? "editor" : "console";
      layout.setActivePane(nextPane);
      (nextPane === "editor" ? codeTabRef : outputTabRef)?.focus();
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      layout.setActivePane("editor");
      codeTabRef?.focus();
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      layout.setActivePane("console");
      outputTabRef?.focus();
    }
  }

  return (
    <div
      aria-label="Workspace pane"
      class="relative grid h-11 min-w-29 shrink-0 grid-cols-2"
      role="tablist"
    >
      <span
        aria-hidden="true"
        class={cn(
          "bg-on-surface/8 dark:bg-on-surface/11 ease-out-strong pointer-events-none absolute inset-y-0 left-0 w-1/2 rounded-lg transition-transform duration-180 motion-reduce:transition-none",
          "after:bg-on-surface dark:after:bg-primary after:absolute after:bottom-0.75 after:left-1/2 after:h-0.5 after:w-5 after:-translate-x-1/2 after:rounded-full",
          isConsoleActive() ? "translate-x-full" : "translate-x-0"
        )}
        data-pane-indicator={layout.activePane()}
      />
      <button
        aria-selected={isCodeActive() ? "true" : "false"}
        class={cn(
          MOBILE_PANE_TAB_CLASS,
          isCodeActive()
            ? "text-on-surface font-semibold opacity-100"
            : "text-on-surface-variant hover:text-on-surface font-medium opacity-72 hover:opacity-95"
        )}
        onClick={() => layout.setActivePane("editor")}
        onKeyDown={handleTabKeyDown}
        ref={(el) => {
          codeTabRef = el;
        }}
        role="tab"
        tabindex={isCodeActive() ? 0 : -1}
        type="button"
      >
        Code
      </button>
      <button
        aria-selected={isConsoleActive() ? "true" : "false"}
        class={cn(
          MOBILE_PANE_TAB_CLASS,
          isConsoleActive()
            ? "text-on-surface font-semibold opacity-100"
            : "text-on-surface-variant hover:text-on-surface font-medium opacity-72 hover:opacity-95"
        )}
        onClick={() => layout.setActivePane("console")}
        onKeyDown={handleTabKeyDown}
        ref={(el) => {
          outputTabRef = el;
        }}
        role="tab"
        tabindex={isConsoleActive() ? 0 : -1}
        type="button"
      >
        Output
        <Show when={props.outputIndicator !== "none"}>
          <span
            aria-hidden="true"
            class={cn(
              "border-surface ease-out-strong pointer-events-none absolute top-1.5 right-1.5 size-2 scale-100 rounded-full border opacity-100 transition-[opacity,transform] duration-160 motion-reduce:transition-opacity starting:scale-85 starting:opacity-0 motion-reduce:starting:scale-100",
              props.outputIndicator === "error" ? "bg-error" : "bg-primary"
            )}
            data-indicator={props.outputIndicator}
          />
        </Show>
      </button>
    </div>
  );
}

function MobileTrustButton(_props: VoidProps) {
  const core = useEditor();
  return (
    <Button
      class={cn(
        "border-log-warn bg-log-warn/10 text-log-warn hover:bg-log-warn/20 min-h-11 flex-1 rounded-lg border px-3 text-xs font-semibold",
        MOBILE_PRESS_FEEDBACK_CLASS
      )}
      onClick={() => core.overlays.open("trust-required")}
      type="button"
      variant="outline"
    >
      <Icon icon={ShieldAlert} />
      Trust
    </Button>
  );
}

function MobileRetryButton(_props: VoidProps) {
  const core = useEditor();
  return (
    <Button
      class={cn(
        "border-error/60 bg-error/15 text-error hover:bg-error/25 min-h-11 flex-1 rounded-lg border px-3 text-xs font-semibold",
        MOBILE_PRESS_FEEDBACK_CLASS
      )}
      onClick={() => core.commands.retryEngineInit()}
      type="button"
      variant="outline"
    >
      <Icon icon={RefreshCcw} />
      Retry
    </Button>
  );
}

function MobileRunOrStopButton(_props: VoidProps) {
  const core = useEditor();
  const layout = useWorkspaceLayout();

  const isRunPending = () =>
    isPending(() => core.commands.runState()) ||
    isPending(() => core.engine.executionState()) ||
    core.engine.isRunning();

  function handleRunClick() {
    if (!core.session.isTrustRequired()) {
      // Defer the pane switch past the action flush so runCode does not hold activePane.
      onFlush(() => layout.setActivePane("console"));
    }
    core.commands.runCode();
  }

  return (
    <Show
      fallback={
        <Button
          class={cn(
            "bg-primary text-on-primary hover:bg-primary/90 min-h-11 flex-1 rounded-lg px-3 text-xs font-semibold",
            MOBILE_PRESS_FEEDBACK_CLASS
          )}
          onClick={handleRunClick}
          type="button"
          variant="primary"
        >
          <Icon icon={Play} />
          Run
        </Button>
      }
      when={isRunPending()}
    >
      <Button
        class={cn(
          "border-error/60 bg-error/15 text-error hover:bg-error/25 min-h-11 flex-1 rounded-lg border px-3 text-xs font-semibold",
          MOBILE_PRESS_FEEDBACK_CLASS
        )}
        onClick={() => core.commands.interruptExecution()}
        type="button"
        variant="outline"
      >
        <Icon icon={Square} />
        Stop
      </Button>
    </Show>
  );
}

function MobilePrimaryAction(_props: VoidProps) {
  const core = useEditor();

  return (
    <Show
      fallback={<MobileTrustButton />}
      when={!core.session.isTrustRequired()}
    >
      <Errored fallback={<MobileRetryButton />}>
        <Loading fallback={<MobileRunOrStopButton />}>
          {(() => {
            core.engine.engine();
            return null;
          })()}
          <MobileRunOrStopButton />
        </Loading>
      </Errored>
    </Show>
  );
}

function MobileContextualAction(_props: VoidProps) {
  const core = useEditor();
  const pwa = usePwaUpdate();
  const layout = useWorkspaceLayout();
  const [isUpdating, setIsUpdating] = createSignal(false);

  const hasOutput = () => {
    const currentStats = core.output.stats();
    return currentStats.retainedEntries + currentStats.evictedEntries > 0;
  };
  const shouldShowClear = () =>
    layout.activePane() === "console" && hasOutput();
  const shouldShowReload = () => !shouldShowClear() && pwa.updateAvailable();

  function handleReloadClick() {
    setIsUpdating(true);
    pwa.applyUpdate();
  }

  return (
    <>
      <Show when={shouldShowClear()}>
        <Button
          aria-label="Clear output"
          class={cn(
            "min-h-11 min-w-11 shrink-0 rounded-lg",
            MOBILE_PRESS_FEEDBACK_CLASS
          )}
          onClick={() => core.output.clearEntries()}
          size="icon"
          type="button"
          variant="ghost"
        >
          <Icon icon={Trash} />
        </Button>
      </Show>
      <Show when={shouldShowReload()}>
        <Button
          aria-label="Reload app"
          class={cn(
            "bg-primary text-on-primary hover:bg-primary/90 min-h-11 min-w-11 shrink-0 rounded-lg",
            MOBILE_PRESS_FEEDBACK_CLASS
          )}
          disabled={isUpdating()}
          onClick={handleReloadClick}
          size="icon"
          type="button"
          variant="primary"
        >
          <Icon class={cn(isUpdating() && "animate-spin")} icon={RefreshCw} />
        </Button>
      </Show>
    </>
  );
}

function MobileOverflowMenu(_props: VoidProps) {
  const core = useEditor();
  const pwa = usePwaUpdate();

  return (
    <Dropdown.Root offset={8} placement="top-end">
      <Dropdown.Trigger
        aria-label="More"
        as={Button}
        class={cn(
          "relative min-h-11 min-w-11 shrink-0 rounded-lg",
          MOBILE_PRESS_FEEDBACK_CLASS
        )}
        size="icon"
        type="button"
        variant="ghost"
      >
        <Icon icon={EllipsisVertical} size={16} />
        <Show when={pwa.updateAvailable()}>
          <span
            aria-hidden="true"
            class="border-surface bg-primary pointer-events-none absolute top-2 right-2 size-2 rounded-full border"
            data-indicator="pwa-update"
          />
        </Show>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content class="min-w-48 origin-bottom-right">
          <Dropdown.Group>
            <Dropdown.Item
              class={MOBILE_MENU_ITEM_CLASS}
              onSelect={() => core.overlays.open("project-rename")}
            >
              Rename Project
            </Dropdown.Item>
            <Dropdown.Link
              class={MOBILE_MENU_ITEM_CLASS}
              href="/"
              target="_blank"
            >
              New Project
            </Dropdown.Link>
            <Dropdown.Item
              class={MOBILE_MENU_ITEM_CLASS}
              onSelect={() => core.overlays.open("load-file")}
            >
              Open File
            </Dropdown.Item>
            <Dropdown.Item
              class={MOBILE_MENU_ITEM_CLASS}
              onSelect={() => core.commands.openShare()}
            >
              Share
            </Dropdown.Item>
          </Dropdown.Group>
          <Dropdown.Separator />
          <Dropdown.Group>
            <Dropdown.Item
              class={MOBILE_MENU_ITEM_CLASS}
              onSelect={() => core.overlays.open("engine-selector")}
            >
              Select Engine
            </Dropdown.Item>
            <Dropdown.Item
              class={MOBILE_MENU_ITEM_CLASS}
              onSelect={() => core.overlays.open("engine-settings")}
            >
              Engine Settings
            </Dropdown.Item>
            <Dropdown.Item
              class={MOBILE_MENU_ITEM_CLASS}
              onSelect={() => core.overlays.toggle("settings")}
            >
              Settings
            </Dropdown.Item>
          </Dropdown.Group>
          <Show when={pwa.updateAvailable()}>
            <Dropdown.Separator />
            <Dropdown.Group>
              <Dropdown.Item
                class={MOBILE_MENU_ITEM_CLASS}
                onSelect={() => pwa.applyUpdate()}
              >
                Reload App
              </Dropdown.Item>
            </Dropdown.Group>
          </Show>
          <Dropdown.Separator />
          <Dropdown.Group>
            <Dropdown.Link
              class={MOBILE_MENU_ITEM_CLASS}
              href="https://github.com/pkcarreno/glyphide"
              rel="noopener noreferrer"
              target="_blank"
            >
              GitHub
              <ExternalLink class="ml-auto size-3 opacity-60" />
            </Dropdown.Link>
            <Dropdown.Caption>
              Glyphide v{import.meta.env.VITE_APP_VERSION}
            </Dropdown.Caption>
          </Dropdown.Group>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

interface MobileActionBarProps
  extends Omit<JSX.HTMLAttributes<HTMLElement>, "children"> {
  class?: string;
}

/**
 * Detached floating action bar for mobile viewports below the `md` breakpoint.
 * Holds the pane switcher, primary action, contextual slot, overflow menu,
 * and the tucked read-only context bar underneath.
 */
function MobileActionBar(props: VoidProps<MobileActionBarProps>) {
  const rest = omit(props, "class", "ref");
  const core = useEditor();
  const layout = useWorkspaceLayout();
  const outputIndicator = createOutputUnreadIndicator(
    core.output,
    layout.activePane
  );
  const isMobileViewport = createIsMobileViewport();
  const isVirtualKeyboardOpen = createVirtualKeyboardOpen();
  const isDockHidden = () => isMobileViewport() && isVirtualKeyboardOpen();
  const [isContextExpanded, setIsContextExpanded] = createSignal(false);
  let dockRef: HTMLElement | undefined;
  let contextToggleRef: HTMLButtonElement | undefined;

  createEffect(
    () => isDockHidden(),
    (isHidden) => {
      if (isHidden) {
        setIsContextExpanded(false);
      }
    }
  );

  createEffect(
    () => isContextExpanded(),
    (isExpanded) => {
      if (!isExpanded) {
        return;
      }

      const handleOutsidePointer = (event: Event) => {
        const target = event.target as Node | null;
        if (target && dockRef && !dockRef.contains(target)) {
          setIsContextExpanded(false);
        }
      };

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape" || event.defaultPrevented) {
          return;
        }
        event.preventDefault();
        setIsContextExpanded(false);
        contextToggleRef?.focus();
      };

      document.addEventListener("pointerdown", handleOutsidePointer);
      document.addEventListener("mousedown", handleOutsidePointer);
      document.addEventListener("keydown", handleKeyDown);
      return () => {
        document.removeEventListener("pointerdown", handleOutsidePointer);
        document.removeEventListener("mousedown", handleOutsidePointer);
        document.removeEventListener("keydown", handleKeyDown);
      };
    }
  );

  return (
    <Show when={!isDockHidden()}>
      {/* Keep a 1rem bottom clearance so the dock stays outside iOS Safari's bottom edge sampler. */}
      <nav
        aria-label="Workspace actions"
        class={cn(
          "pointer-events-none fixed right-[calc(env(safe-area-inset-right,0px)+0.75rem)] bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] left-[calc(env(safe-area-inset-left,0px)+0.75rem)] z-30 flex flex-col items-center",
          props.class
        )}
        ref={[
          (el: HTMLElement) => {
            dockRef = el;
          },
          props.ref,
        ]}
        {...rest}
      >
        <div class="bg-surface ring-on-surface/10 pointer-events-auto relative z-10 flex w-full max-w-md items-center gap-1 rounded-xl p-1 ring-1">
          <MobilePaneSwitcher outputIndicator={outputIndicator()} />
          <MobilePrimaryAction />
          <MobileContextualAction />
          <MobileOverflowMenu />
        </div>
        <MobileContextBar
          isExpanded={isContextExpanded()}
          onToggle={() => setIsContextExpanded((current) => !current)}
          toggleRef={(el) => {
            contextToggleRef = el;
          }}
        />
      </nav>
    </Show>
  );
}

/** @public */
export { MobileActionBar, type MobileActionBarProps };
