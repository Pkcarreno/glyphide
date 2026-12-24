import type { OutputStats } from "../core/models/output.ts";
import { formatCompactCount } from "./format-compact-count.ts";

const BYTES_PER_MEGABYTE = 1024 * 1024;

// Fixed locale keeps full counts consistent with the compact counts and the English UI.
const fullCountFormat = new Intl.NumberFormat("en-US");

/** Glossary-aligned note explaining oldest-first eviction at the Output Memory Limit. */
export const OUTPUT_EVICTION_NOTE =
  "Oldest entries are dropped when output memory reaches the limit.";

/** Formats an integer entry count with en-US digit grouping. */
export function formatFullCount(count: number): string {
  return fullCountFormat.format(count);
}

/** Formats a byte count in megabytes with one decimal place. */
export function formatMegabytes(bytes: number): string {
  return `${(bytes / BYTES_PER_MEGABYTE).toFixed(1)} MB`;
}

/** Formats an entry count using the singular or plural noun. */
export function formatEntryCount(
  count: number,
  formatCount: (value: number) => string
): string {
  return `${formatCount(count)} ${count === 1 ? "entry" : "entries"}`;
}

/** Formats a compact summary of retained and dropped entries for status strips. */
export function formatCompactOutputSummary(stats: OutputStats): string {
  const retained = formatEntryCount(stats.retainedEntries, formatCompactCount);
  if (stats.evictedEntries > 0) {
    return `${retained} - ${formatCompactCount(stats.evictedEntries)} dropped`;
  }
  return retained;
}

/** Formats output memory usage against the active Output Memory Limit. */
export function formatOutputMemoryUsage(stats: OutputStats): string {
  return `${formatMegabytes(stats.usedBytes)} / ${formatMegabytes(stats.maxMemoryBytes)}`;
}
