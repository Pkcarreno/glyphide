import type { JSX } from "@solidjs/web";
import type { VoidProps } from "solid-js";
import { createSignal, omit, Show } from "solid-js";
import type { OutputStats } from "../../core/models/output.ts";
import { cn } from "../../helpers/cn.ts";
import {
  formatCompactOutputSummary,
  formatEntryCount,
  formatFullCount,
  formatMegabytes,
  formatOutputMemoryUsage,
  OUTPUT_EVICTION_NOTE,
} from "../../helpers/format-output-metrics.ts";
import { Popover } from "../atoms/Popover.tsx";

/**
 * Props for the OutputUsageIndicator component.
 */
interface OutputUsageIndicatorProps
  extends Omit<JSX.HTMLAttributes<HTMLSpanElement>, "children"> {
  class?: string;
  /** Retention and memory metrics of the output. */
  stats: OutputStats;
}

interface UsageRowProps {
  label: string;
  value: string;
}

function UsageRow(props: VoidProps<UsageRowProps>) {
  return (
    <div class="flex items-baseline justify-between gap-4">
      <dt class="text-token-comment">{props.label}</dt>
      <dd class="text-on-surface tabular-nums">{props.value}</dd>
    </div>
  );
}

/**
 * Compact output usage summary with a breakdown tooltip.
 * Shows retained and dropped entries, the total emitted entries, and
 * output memory use against the Output Memory Limit.
 */
function OutputUsageIndicator(props: VoidProps<OutputUsageIndicatorProps>) {
  const rest = omit(props, "class", "stats");
  const [isOpen, setIsOpen] = createSignal(false);

  const hasDroppedEntries = () => props.stats.evictedEntries > 0;
  const totalEntries = () =>
    props.stats.retainedEntries + props.stats.evictedEntries;
  const memoryUsage = () => formatOutputMemoryUsage(props.stats);
  const accessibleLabel = () => {
    const retained = `${formatEntryCount(props.stats.retainedEntries, formatFullCount)} in memory`;
    const dropped = hasDroppedEntries()
      ? `, ${formatFullCount(props.stats.evictedEntries)} dropped`
      : "";
    return `${retained}${dropped}, ${formatMegabytes(props.stats.usedBytes)} of ${formatMegabytes(props.stats.maxMemoryBytes)} used`;
  };

  return (
    <Popover.Root isOpen={isOpen()} position="top">
      <Popover.Trigger
        aria-label={accessibleLabel()}
        // Stats change on every flushed frame; a polite live region would flood screen readers.
        aria-live="off"
        as="span"
        class={cn(
          "hover:text-on-surface cursor-help rounded-sm tabular-nums transition-colors",
          props.class
        )}
        onBlur={() => setIsOpen(false)}
        onFocus={() => setIsOpen(true)}
        onMouseEnter={() => setIsOpen(true)}
        onMouseLeave={() => setIsOpen(false)}
        role="status"
        tabindex={0}
        {...rest}
      >
        {formatCompactOutputSummary(props.stats)}
      </Popover.Trigger>
      <Popover.Portal>
        {/* Keep the breakdown non-interactive so clicks reach controls underneath. */}
        <Popover.Positioner class="pointer-events-none">
          <Popover.Popup
            class="pointer-events-none w-max max-w-64 px-2 py-1.5 text-xs"
            role="tooltip"
          >
            <span class="text-on-surface font-semibold">Output</span>
            <dl class="mt-1.5 flex flex-col gap-0.5">
              <UsageRow
                label="In memory"
                value={formatEntryCount(
                  props.stats.retainedEntries,
                  formatFullCount
                )}
              />
              <Show when={hasDroppedEntries()}>
                <UsageRow
                  label="Dropped"
                  value={formatEntryCount(
                    props.stats.evictedEntries,
                    formatFullCount
                  )}
                />
                <UsageRow
                  label="Total emitted"
                  value={formatEntryCount(totalEntries(), formatFullCount)}
                />
              </Show>
            </dl>
            <dl class="border-outline-variant mt-1.5 border-t pt-1.5">
              <UsageRow label="Memory" value={memoryUsage()} />
            </dl>
            <Show when={hasDroppedEntries()}>
              <span class="text-token-comment text-tooltip-meta mt-1.5 block">
                {OUTPUT_EVICTION_NOTE}
              </span>
            </Show>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** @public */
export { OutputUsageIndicator, type OutputUsageIndicatorProps };
