// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  computeScrollMapping,
  MAX_PHYSICAL_SCROLL_HEIGHT,
  reanchorScaledScroll,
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
    expect(mapping.maxPhysicalScrollTop).toBe(MAX_PHYSICAL_SCROLL_HEIGHT - 480);
    expect(mapping.maxLogicalScrollTop).toBe(totalLogicalHeight - 480);
    expect(mapping.maxScrollOffset).toBe(
      totalLogicalHeight - MAX_PHYSICAL_SCROLL_HEIGHT
    );
    expect(mapping.scrollOffset).toBe(
      totalLogicalHeight - MAX_PHYSICAL_SCROLL_HEIGHT
    );
  });

  it("scrolls 1:1 with constant row translateY when anchoredScrollOffset is provided", () => {
    const totalLogicalHeight = 2_000_000 * 24;
    const anchoredOffset = totalLogicalHeight - MAX_PHYSICAL_SCROLL_HEIGHT;

    const atBottom = computeScrollMapping(
      totalLogicalHeight,
      480,
      MAX_PHYSICAL_SCROLL_HEIGHT - 480,
      anchoredOffset
    );
    const afterWheelUp = computeScrollMapping(
      totalLogicalHeight,
      480,
      MAX_PHYSICAL_SCROLL_HEIGHT - 480 - 120,
      anchoredOffset
    );

    expect(afterWheelUp.logicalScrollTop).toBe(atBottom.logicalScrollTop - 120);
    expect(afterWheelUp.scrollOffset).toBe(anchoredOffset);
    expect(afterWheelUp.toPhysicalRowTop(1_999_990 * 24)).toBe(
      atBottom.toPhysicalRowTop(1_999_990 * 24)
    );
  });
});

describe("reanchorScaledScroll", () => {
  const maxPhysical = MAX_PHYSICAL_SCROLL_HEIGHT - 480;
  const maxLogical = 2_000_000 * 24 - 480;
  const maxOffset = maxLogical - maxPhysical;

  it("re-anchors downward into headroom when scrolling up at the physical top edge", () => {
    expect(
      reanchorScaledScroll(0, 5_000_000, maxPhysical, maxLogical, "up")
    ).toEqual({
      physicalScrollTop: 2_000_000,
      scrollOffset: 3_000_000,
    });
    expect(
      reanchorScaledScroll(0, 0, maxPhysical, maxLogical, "up")
    ).toBeNull();
  });

  it("re-anchors upward into headroom when scrolling down at the physical bottom edge", () => {
    expect(
      reanchorScaledScroll(
        maxPhysical,
        30_000_000,
        maxPhysical,
        maxLogical,
        "down"
      )
    ).toEqual({
      physicalScrollTop: maxPhysical - 2_000_000,
      scrollOffset: 32_000_000,
    });
    expect(
      reanchorScaledScroll(
        maxPhysical,
        maxOffset,
        maxPhysical,
        maxLogical,
        "down"
      )
    ).toBeNull();
  });

  it("returns null inside the interior scroll range", () => {
    expect(
      reanchorScaledScroll(5_000_000, 10_000_000, maxPhysical, maxLogical, "up")
    ).toBeNull();
    expect(
      reanchorScaledScroll(
        5_000_000,
        10_000_000,
        maxPhysical,
        maxLogical,
        "down"
      )
    ).toBeNull();
  });
});
