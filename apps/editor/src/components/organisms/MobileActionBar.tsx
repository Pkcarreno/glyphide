import { OutputTypeCode } from "@glyphide/rpc-protocol/output-batch";
import type { JSX } from "@solidjs/web";
import Code from "lucide-solid/icons/code";
import EllipsisVertical from "lucide-solid/icons/ellipsis-vertical";
import ExternalLink from "lucide-solid/icons/external-link";
import Play from "lucide-solid/icons/play";
import RefreshCcw from "lucide-solid/icons/refresh-ccw";
import RefreshCw from "lucide-solid/icons/refresh-cw";
import ShieldAlert from "lucide-solid/icons/shield-exclamation-point";
import Square from "lucide-solid/icons/square";
import Terminal from "lucide-solid/icons/terminal";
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

function MobilePaneToggler(
  props: VoidProps<{ outputIndicator: OutputIndicatorState }>
) {
  const layout = useWorkspaceLayout();
  const isConsoleActive = () => layout.activePane() === "console";

  function handleTogglePane() {
    layout.setActivePane(isConsoleActive() ? "editor" : "console");
  }

  return (
    <Button
      aria-label={isConsoleActive() ? "Switch to Code" : "Switch to Output"}
      class="border-outline-variant bg-surface-variant/60 text-on-surface hover:bg-surface-variant relative min-h-11 min-w-22 shrink-0 gap-1.5 rounded-lg px-3 text-xs font-medium"
      onClick={handleTogglePane}
      type="button"
      variant="outline"
    >
      <Show
        fallback={
          <>
            <Icon icon={Terminal} />
            <span>Output</span>
          </>
        }
        when={isConsoleActive()}
      >
        <Icon icon={Code} />
        <span>Code</span>
      </Show>
      <Show when={props.outputIndicator !== "none"}>
        <span
          aria-hidden="true"
          class={cn(
            "border-surface pointer-events-none absolute top-1.5 right-1.5 size-2 rounded-full border",
            props.outputIndicator === "error" ? "bg-error" : "bg-primary"
          )}
          data-indicator={props.outputIndicator}
        />
      </Show>
    </Button>
  );
}

function MobileTrustButton(_props: VoidProps) {
  const core = useEditor();
  return (
    <Button
      class="border-log-warn bg-log-warn/10 text-log-warn hover:bg-log-warn/20 min-h-11 flex-1 rounded-lg border px-3 text-xs font-semibold"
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
      class="border-error/60 bg-error/15 text-error hover:bg-error/25 min-h-11 flex-1 rounded-lg border px-3 text-xs font-semibold"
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
          class="border-outline bg-primary text-on-primary hover:bg-primary/90 min-h-11 flex-1 rounded-lg border px-3 text-xs font-semibold"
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
        class="border-error/60 bg-error/15 text-error hover:bg-error/25 min-h-11 flex-1 rounded-lg border px-3 text-xs font-semibold"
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
          class="min-h-11 min-w-11 shrink-0 rounded-lg"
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
          class="border-outline bg-primary text-on-primary hover:bg-primary/90 min-h-11 min-w-11 shrink-0 rounded-lg border"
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
        class="relative min-h-11 min-w-11 shrink-0 rounded-lg"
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
        <Dropdown.Content class="border-outline bg-surface min-w-48 origin-bottom-right rounded-xl border p-1 shadow-none ring-0">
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
 * Holds the pane toggler, primary action, contextual slot, overflow menu,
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
      <nav
        aria-label="Workspace actions"
        class={cn(
          "pointer-events-none fixed right-[calc(env(safe-area-inset-right,0px)+0.75rem)] bottom-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] left-[calc(env(safe-area-inset-left,0px)+0.75rem)] z-30 flex flex-col items-center",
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
        <div class="border-outline bg-surface pointer-events-auto relative z-10 flex w-full max-w-md items-center gap-1 rounded-xl border p-1">
          <MobilePaneToggler outputIndicator={outputIndicator()} />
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
