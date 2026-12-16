import type { ComponentProps, ValidComponent } from "@solidjs/web";
import type { FlowProps } from "solid-js";
import { createSignal, merge, omit, Show } from "solid-js";
import type { PopoverPosition } from "./Popover.tsx";
import { Popover } from "./Popover.tsx";

/**
 * Positioning options for the Tooltip, identical to Popover positions.
 *
 * @public
 */
export type TooltipPosition = PopoverPosition;

/** Properties for the Tooltip component. */
export type TooltipProps<T extends ValidComponent = "div"> = FlowProps<
  {
    /** The element type to render the trigger as. Default: 'div' */
    as?: T;
    /** Optional CSS classes for the trigger. */
    class?: string;
    /** Optional secondary text describing a shortcut or type. */
    meta?: string;
    /** Distance in pixels between the tooltip and the trigger. */
    offset?: number;
    /** Placement of the tooltip relative to the trigger. */
    position?: TooltipPosition;
    /** Optional keyboard shortcut string to display. */
    shortcut?: string;
    /** The primary text content of the tooltip. */
    text: string;
  } & Omit<
    ComponentProps<T>,
    | "as"
    | "children"
    | "class"
    | "text"
    | "meta"
    | "shortcut"
    | "position"
    | "offset"
  >
>;

/**
 * Standard unified tooltip for the Glyphide design system.
 * Enforces consistency by accepting only specific textual props.
 */
export function Tooltip<T extends ValidComponent = "div">(
  rawProps: TooltipProps<T>
) {
  const props = merge(
    {
      as: "div" as T,
      offset: 4,
      position: "bottom" as TooltipPosition,
    },
    rawProps
  );
  const rest = omit(
    props,
    "as",
    "children",
    "class",
    "text",
    "meta",
    "shortcut",
    "position",
    "offset"
  );

  const [isHovered, setIsHovered] = createSignal(false);

  return (
    <Popover.Root
      isOpen={isHovered()}
      offset={props.offset}
      position={props.position}
    >
      <Popover.Trigger
        as={props.as}
        class={props.class}
        onBlur={() => setIsHovered(false)}
        onFocus={() => setIsHovered(true)}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        {...(rest as unknown as ComponentProps<T>)}
      >
        {props.children}
      </Popover.Trigger>
      <Popover.Portal>
        {/* Keep tooltips non-interactive so clicks reach controls underneath. */}
        <Popover.Positioner class="pointer-events-none">
          <Popover.Popup
            class="text-surface pointer-events-none w-max max-w-64 px-2 py-1 text-xs"
            role="tooltip"
          >
            <div class="flex items-baseline justify-between gap-4">
              <span class="text-on-surface text-xs">{props.text}</span>
              <Show when={props.shortcut}>
                <span class="text-token-comment text-tooltip-shortcut font-mono whitespace-nowrap">
                  {props.shortcut}
                </span>
              </Show>
            </div>
            <Show when={props.meta}>
              <span class="text-token-comment text-tooltip-meta mt-1.5 block">
                {props.meta}
              </span>
            </Show>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
