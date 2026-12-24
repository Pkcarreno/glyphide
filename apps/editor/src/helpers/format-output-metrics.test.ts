import { describe, expect, it } from "vitest";
import type { OutputStats } from "../core/models/output.ts";
import {
  formatCompactOutputSummary,
  formatEntryCount,
  formatFullCount,
  formatMegabytes,
  formatOutputMemoryUsage,
  OUTPUT_EVICTION_NOTE,
} from "./format-output-metrics.ts";

const MEGABYTE = 1024 * 1024;

function createStats(overrides: Partial<OutputStats> = {}): OutputStats {
  return {
    evictedEntries: 0,
    maxMemoryBytes: 64 * MEGABYTE,
    retainedEntries: 0,
    usedBytes: 0,
    ...overrides,
  };
}

describe("format-output-metrics", () => {
  it("formats full integer counts with en-US grouping", () => {
    expect(formatFullCount(0)).toBe("0");
    expect(formatFullCount(1200)).toBe("1,200");
    expect(formatFullCount(1_834_221)).toBe("1,834,221");
  });

  it("formats byte counts in megabytes with one decimal place", () => {
    expect(formatMegabytes(0)).toBe("0.0 MB");
    expect(formatMegabytes(3 * MEGABYTE)).toBe("3.0 MB");
    expect(formatMegabytes(61.8 * MEGABYTE)).toBe("61.8 MB");
  });

  it("formats entry counts with singular and plural nouns", () => {
    expect(formatEntryCount(0, formatFullCount)).toBe("0 entries");
    expect(formatEntryCount(1, formatFullCount)).toBe("1 entry");
    expect(formatEntryCount(1200, formatFullCount)).toBe("1,200 entries");
  });

  it("formats compact output summaries with dropped counts when evicted entries exist", () => {
    expect(formatCompactOutputSummary(createStats())).toBe("0 entries");
    expect(
      formatCompactOutputSummary(createStats({ retainedEntries: 1 }))
    ).toBe("1 entry");
    expect(
      formatCompactOutputSummary(createStats({ retainedEntries: 1200 }))
    ).toBe("1.2k entries");
    expect(
      formatCompactOutputSummary(
        createStats({ evictedEntries: 612_000, retainedEntries: 1_834_221 })
      )
    ).toBe("1.8m entries - 612k dropped");
    expect(
      formatCompactOutputSummary(
        createStats({ evictedEntries: 3, retainedEntries: 0 })
      )
    ).toBe("0 entries - 3 dropped");
  });

  it("formats output memory usage against the Output Memory Limit", () => {
    expect(
      formatOutputMemoryUsage(
        createStats({ maxMemoryBytes: 64 * MEGABYTE, usedBytes: 3 * MEGABYTE })
      )
    ).toBe("3.0 MB / 64.0 MB");
  });

  it("exposes the glossary-aligned eviction note", () => {
    expect(OUTPUT_EVICTION_NOTE).toBe(
      "Oldest entries are dropped when output memory reaches the limit."
    );
  });
});
