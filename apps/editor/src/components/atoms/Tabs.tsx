import type { JSX } from "@solidjs/web";
import type { Accessor, FlowProps } from "solid-js";
import {
  createContext,
  createEffect,
  createSignal,
  merge,
  omit,
  onCleanup,
  untrack,
  useContext,
} from "solid-js";
import { cn } from "../../helpers/cn.ts";
import { composeEventHandlers } from "../../helpers/compose-event-handlers.ts";

/* ---------- Context ---------- */

type TabsOrientation = "horizontal" | "vertical";

interface TabsContextValue {
  activeValue: Accessor<string>;
  /** Stable, unique IDs per value for aria linking. */
  generateId: (value: string, kind: "trigger" | "panel") => string;
  /** Returns trigger elements in DOM order (excluding disabled). */
  getNavigableTriggers: () => HTMLElement[];
  orientation: Accessor<TabsOrientation>;
  registerTrigger: (value: string, el: HTMLElement) => void;
  selectValue: (value: string) => void;
  setDisabled: (value: string, isDisabled: boolean) => void;
  unregisterTrigger: (value: string) => void;
}

const TabsContext = createContext<TabsContextValue>();

/**
 * Retrieves the Tabs context.
 * Throws `ContextNotFoundError` if used outside `<Tabs.Root>`.
 *
 * @public
 */
export function useTabs(): TabsContextValue {
  return useContext(TabsContext);
}

/* ---------- Root ---------- */

interface TabsRootProps {
  class?: string;
  /** Uncontrolled initial value. */
  defaultValue?: string;
  /** Fires when active tab changes. */
  onValueChange?: (value: string) => void;
  /** Semantic orientation for ARIA. Layout is CSS-driven. */
  orientation?: TabsOrientation;
  /** Controlled active value. */
  value?: string;
}

/**
 * Tabs root that owns the active value and provides context to sub-components.
 * Supports both controlled and uncontrolled modes.
 */
function TabsRoot(rawProps: FlowProps<TabsRootProps>) {
  const props = merge(
    {
      defaultValue: "",
      orientation: "horizontal" as TabsOrientation,
    },
    rawProps
  );
  const isControlled = () => props.value !== undefined;
  const [internalValue, setInternalValue] = createSignal(
    untrack(() => props.defaultValue)
  );
  const activeValue = () =>
    isControlled() ? (props.value ?? "") : internalValue();

  // Map keeps DOM order via insertion order; keyed by value for O(1) lookup.
  // Plain Maps avoid reactive writes during owned scopes (e.g. onCleanup);
  // roving tabindex is synced imperatively via syncTabindex().
  const triggerMap = new Map<string, HTMLElement>();
  // Disabled state per value (kept in sync by triggers via context callback).
  const disabledMap = new Map<string, boolean>();

  // Stable per-value ID counter — increments per value, so the trigger and
  // matching panel can share the same root ID (e.g. "tabs-a").
  const idRoots = new Map<string, number>();
  let idSeed = 0;
  const generateId = (value: string, kind: "trigger" | "panel"): string => {
    let root = idRoots.get(value);
    if (root === undefined) {
      idSeed += 1;
      root = idSeed;
      idRoots.set(value, root);
    }
    return `tabs-${root}-${kind}`;
  };

  const selectValue = (next: string) => {
    if (disabledMap.get(next)) {
      return;
    }
    if (!isControlled()) {
      setInternalValue(next);
    }
    props.onValueChange?.(next);
  };

  const getNavigableTriggers = (): HTMLElement[] =>
    Array.from(triggerMap.values()).filter(
      (el) => !disabledMap.get(el.dataset.tabValue ?? "")
    );

  // Guarantees at least one enabled trigger holds tabindex="0" when activeValue
  // is unset, unmatched, or disabled, preventing an unreachable tablist.
  const syncTabindex = () => {
    const active = untrack(activeValue);
    const navigable = getNavigableTriggers();
    const tabbableEl =
      (active
        ? navigable.find((el) => el.dataset.tabValue === active)
        : undefined) ?? navigable[0];

    for (const el of triggerMap.values()) {
      el.tabIndex = el === tabbableEl ? 0 : -1;
    }
  };

  const registerTrigger = (value: string, el: HTMLElement) => {
    triggerMap.set(value, el);
    syncTabindex();
  };

  const unregisterTrigger = (value: string) => {
    triggerMap.delete(value);
    disabledMap.delete(value);
    syncTabindex();
  };

  const setDisabled = (value: string, isDisabled: boolean) => {
    if (isDisabled) {
      disabledMap.set(value, true);
    } else {
      disabledMap.delete(value);
    }
    syncTabindex();
  };

  createEffect(activeValue, () => {
    syncTabindex();
  });

  const context: TabsContextValue = {
    activeValue,
    generateId,
    getNavigableTriggers,
    orientation: () => props.orientation,
    registerTrigger,
    selectValue,
    setDisabled,
    unregisterTrigger,
  };

  return (
    <TabsContext value={context}>
      <div class={cn(props.class)}>{props.children}</div>
    </TabsContext>
  );
}

/* ---------- List ---------- */

interface TabsListProps
  extends Omit<JSX.HTMLAttributes<HTMLDivElement>, "children"> {
  class?: string;
}

/**
 * Container for trigger elements with `role="tablist"`.
 * Handles orientation-aware keyboard navigation (Arrow keys, Home, End).
 */
function TabsList(props: FlowProps<TabsListProps>) {
  const rest = omit(props, "class", "children");
  const ctx = useTabs();

  const focusAndSelect = (el: HTMLElement) => {
    const value = el.dataset.tabValue;
    if (value) {
      ctx.selectValue(value);
    }
    el.focus();
  };

  const findCurrentIndex = (triggers: HTMLElement[]): number => {
    const active = document.activeElement as HTMLElement | null;
    if (active) {
      const focusedIndex = triggers.indexOf(active);
      if (focusedIndex >= 0) {
        return focusedIndex;
      }
    }
    return triggers.findIndex(
      (el) => el.dataset.tabValue === ctx.activeValue()
    );
  };

  const stepBy = (delta: number) => (triggers: HTMLElement[]) => {
    const base = findCurrentIndex(triggers);
    const start = Math.max(base, 0);
    const next = (start + delta + triggers.length) % triggers.length;
    focusAndSelect(triggers[next] as HTMLElement);
  };

  const goToFirst = (triggers: HTMLElement[]) => {
    focusAndSelect(triggers[0] as HTMLElement);
  };

  const goToLast = (triggers: HTMLElement[]) => {
    focusAndSelect(triggers.at(-1) as HTMLElement);
  };

  const buildKeyMap = (): Record<string, (triggers: HTMLElement[]) => void> => {
    const isHorizontal = ctx.orientation() === "horizontal";
    return {
      ...(isHorizontal
        ? {
            ArrowLeft: stepBy(-1),
            ArrowRight: stepBy(1),
          }
        : {
            ArrowDown: stepBy(1),
            ArrowUp: stepBy(-1),
          }),
      End: goToLast,
      Home: goToFirst,
    };
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    const triggers = ctx.getNavigableTriggers();
    if (triggers.length === 0) {
      return;
    }
    const handler = buildKeyMap()[e.key];
    if (handler) {
      e.preventDefault();
      handler(triggers);
    }
  };

  return (
    <div
      aria-orientation={ctx.orientation()}
      class={cn("flex gap-1", props.class)}
      onKeyDown={handleKeyDown}
      role="tablist"
      {...rest}
    >
      {props.children}
    </div>
  );
}

/* ---------- Trigger ---------- */

interface TabsTriggerProps
  extends Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  class?: string;
  /** When true, the trigger is not interactive. */
  disabled?: boolean;
  /** Unique value identifying this tab. */
  value: string;
}

/**
 * Individual tab button with `role="tab"`.
 * Applies ARIA, roving tabindex, registers with context, and renders visual states.
 */
function TabsTrigger(rawProps: FlowProps<TabsTriggerProps>) {
  const props = merge({ disabled: false }, rawProps);
  const rest = omit(
    props,
    "class",
    "children",
    "value",
    "disabled",
    "ref",
    "onClick"
  );
  const ctx = useTabs();
  const initialValue = untrack(() => props.value);

  const triggerId = () => ctx.generateId(props.value, "trigger");
  const panelId = () => ctx.generateId(props.value, "panel");

  const isActive = () => ctx.activeValue() === props.value;

  const handleClick = () => {
    if (props.disabled) {
      return;
    }
    ctx.selectValue(props.value);
  };

  const localRef = (node: HTMLButtonElement) => {
    ctx.registerTrigger(initialValue, node);
  };

  createEffect(
    () => [props.value, props.disabled] as const,
    ([tabValue, isDisabled]) => {
      ctx.setDisabled(tabValue, isDisabled);
      return () => {
        ctx.setDisabled(tabValue, false);
      };
    }
  );

  onCleanup(() => {
    ctx.unregisterTrigger(initialValue);
  });

  return (
    <button
      aria-controls={panelId()}
      aria-selected={isActive() ? "true" : "false"}
      class={cn(
        "focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 rounded-md px-3 py-2 text-left text-sm font-medium transition-colors outline-none focus-visible:ring-3 aria-invalid:ring-3",
        "flex-1 md:w-full pointer-coarse:min-h-11 pointer-coarse:px-4",
        isActive()
          ? "bg-surface-variant text-on-surface"
          : "text-on-surface-variant hover:bg-surface-variant/50 hover:text-on-surface",
        props.disabled && "cursor-not-allowed opacity-50",
        props.class
      )}
      data-tab-value={props.value}
      disabled={props.disabled}
      id={triggerId()}
      onClick={composeEventHandlers(handleClick, props.onClick)}
      ref={[localRef, props.ref]}
      role="tab"
      type="button"
      {...rest}
    >
      {props.children}
    </button>
  );
}

/* ---------- Content ---------- */

interface TabsContentProps
  extends Omit<JSX.HTMLAttributes<HTMLDivElement>, "children"> {
  class?: string;
  /** Must match a Tabs.Trigger value. */
  value: string;
}

/**
 * Tab panel with `role="tabpanel"`.
 * Mounts all panels; hides non-active ones via the `hidden` attribute.
 */
function TabsContent(props: FlowProps<TabsContentProps>) {
  const rest = omit(props, "class", "children", "value");
  const ctx = useTabs();

  const triggerId = () => ctx.generateId(props.value, "trigger");
  const panelId = () => ctx.generateId(props.value, "panel");
  const isActive = () => ctx.activeValue() === props.value;

  return (
    <div
      aria-labelledby={triggerId()}
      class={cn(
        "focus-visible:border-ring focus-visible:ring-ring/50 flex flex-col gap-8 rounded-md outline-none focus-visible:ring-3",
        props.class
      )}
      hidden={!isActive()}
      id={panelId()}
      role="tabpanel"
      {...rest}
    >
      {props.children}
    </div>
  );
}

/* ---------- Unified Namespace ---------- */

/**
 * Composable Tabs compound component.
 * Follows WAI-ARIA Tabs pattern with roving tabindex and automatic activation.
 *
 * @public
 */
export const Tabs = {
  Content: TabsContent,
  List: TabsList,
  Root: TabsRoot,
  Trigger: TabsTrigger,
};
