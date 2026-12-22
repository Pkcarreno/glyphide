import { describe, expect, it } from "vitest";
import {
  computeScrollMapping,
  MAX_PHYSICAL_SCROLL_HEIGHT,
  SparseHeightIndex,
} from "./virtual-list-layout.ts";

describe("SparseHeightIndex", () => {
  it("computes total height, offsets, and visible ranges in uniform mode with zero stored deltas", () => {
    const index = new SparseHeightIndex<number>();
    expect(index.size).toBe(0);
    expect(index.getTotalLogicalHeight(100, 24)).toBe(2400);
    expect(index.getLogicalOffset(10, 24)).toBe(240);
    expect(index.findStartIndex(100, 250, 24)).toBe(10);
    expect(index.findVisibleRange(100, 240, 120, 24, 2)).toEqual({
      end: 17,
      start: 8,
    });
  });

  it("tracks positive and negative deltas sparsely and deletes entries reset to default height", () => {
    const index = new SparseHeightIndex<number>();
    expect(index.recordHeight(0, 0, 50, 24)).toBe(true);
    expect(index.recordHeight(2, 2, 14, 24)).toBe(true);
    expect(index.recordHeight(1, 1, 24, 24)).toBe(false);
    expect(index.size).toBe(2);

    expect(index.getTotalLogicalHeight(4, 24)).toBe(112);
    expect(index.getLogicalOffset(1, 24)).toBe(50);
    expect(index.getLogicalOffset(2, 24)).toBe(74);
    expect(index.getLogicalOffset(3, 24)).toBe(88);
    expect(index.findStartIndex(4, 49, 24)).toBe(0);
    expect(index.findStartIndex(4, 50, 24)).toBe(1);
    expect(index.findStartIndex(4, 88, 24)).toBe(3);

    expect(index.recordHeight(0, 0, 24, 24)).toBe(true);
    expect(index.size).toBe(1);
    expect(index.getTotalLogicalHeight(4, 24)).toBe(86);
  });

  it("shifts numeric keys on front eviction and prunes removed keys on reconcile", () => {
    const index = new SparseHeightIndex<number>();
    index.recordHeight(10, 0, 60, 24);
    index.recordHeight(12, 2, 14, 24);

    const keys = [11, 12, 13];
    index.reconcile(keys.length, (rowIndex) => keys[rowIndex], 24);
    expect(index.size).toBe(1);
    expect(index.getTotalLogicalHeight(3, 24)).toBe(62);
    expect(index.getLogicalOffset(2, 24)).toBe(38);

    index.reconcile(0, () => -1, 24);
    expect(index.size).toBe(0);
  });
});

describe("computeScrollMapping", () => {
  it("maps scroll coordinates 1:1 below MAX_PHYSICAL_SCROLL_HEIGHT", () => {
    const mapping = computeScrollMapping(5000, 400, 1200);
    expect(mapping.isScaled).toBe(false);
    expect(mapping.physicalScrollHeight).toBe(5000);
    expect(mapping.logicalScrollTop).toBe(1200);
    expect(mapping.toPhysicalRowTop(2400)).toBe(2400);
  });

  it("scales proportionally above MAX_PHYSICAL_SCROLL_HEIGHT so the last row stays inside 10,000,000 px", () => {
    const totalLogicalHeight = 2_000_000 * 24;
    const mapping = computeScrollMapping(
      totalLogicalHeight,
      480,
      MAX_PHYSICAL_SCROLL_HEIGHT - 480
    );
    expect(mapping.isScaled).toBe(true);
    expect(mapping.physicalScrollHeight).toBe(MAX_PHYSICAL_SCROLL_HEIGHT);
    expect(mapping.logicalScrollTop).toBe(totalLogicalHeight - 480);
    expect(mapping.toPhysicalRowTop(1_999_999 * 24)).toBe(
      MAX_PHYSICAL_SCROLL_HEIGHT - 24
    );
  });
});
