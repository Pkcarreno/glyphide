/**
 * Maximum physical spacer height in pixels to stay safely below Firefox
 * (~17.89M px) and Chromium (~33.55M px) CSS layout ceilings.
 *
 * @public
 */
export const MAX_PHYSICAL_SCROLL_HEIGHT = 10_000_000;

const LINEAR_RECONCILE_LIMIT = 2048;

/**
 * Visible item index window `[start, end)` before key lookup.
 *
 * @public
 */
export interface VisibleRange {
  /** Exclusive end index. */
  end: number;
  /** Inclusive start index. */
  start: number;
}

/**
 * Proportional scroll coordinate mapping between physical DOM coordinates and
 * logical virtual list coordinates.
 *
 * @public
 */
export interface ScrollMapping {
  /** Whether logical height exceeds `MAX_PHYSICAL_SCROLL_HEIGHT`. */
  isScaled: boolean;
  /** Logical scrollTop corresponding to the current physical scrollTop. */
  logicalScrollTop: number;
  /** Clamped physical spacer height in pixels. */
  physicalScrollHeight: number;
  /** Converts a logical row top coordinate to a physical translateY coordinate. */
  toPhysicalRowTop: (logicalRowTop: number) => number;
}

interface MeasuredRowRecord {
  height: number;
  index: number;
}

interface ReconcileContext<K> {
  count: number;
  firstKey: K;
  getKeyAt: (index: number) => K;
  hasNumericBounds: boolean;
  lastKey: K;
  numericShift: number;
}

/**
 * Sparse measured-height delta index that stores only rows whose measured
 * height differs from `defaultItemHeight`.
 *
 * - Total height and appends run in O(1).
 * - Offset calculation and scrollTop binary search run in O(log M), where M is
 *   the count of non-default-height rows.
 */
export class SparseHeightIndex<K> {
  private readonly measuredByKey = new Map<K, MeasuredRowRecord>();
  private indices: number[] = [];
  private deltas: number[] = [];
  private prefixDeltas: number[] = [0];
  private totalDelta = 0;
  private mutationVersion = 0;
  private builtVersion = 0;
  private lastDefaultHeight = 24;
  private previousFirstKey: K | undefined;

  /** Removes all cached height deltas and resets index arrays. */
  clear(): void {
    this.measuredByKey.clear();
    this.indices = [];
    this.deltas = [];
    this.prefixDeltas = [0];
    this.totalDelta = 0;
    this.previousFirstKey = undefined;
    this.builtVersion = this.mutationVersion;
  }

  /** Number of non-default-height rows currently tracked. */
  get size(): number {
    return this.measuredByKey.size;
  }

  /**
   * Records a measured row height. Returns true if the sparse delta index
   * changed and layout must recompute.
   */
  recordHeight(
    key: K,
    index: number,
    height: number,
    defaultItemHeight: number
  ): boolean {
    if (!Number.isFinite(height) || height <= 0) {
      return false;
    }

    this.lastDefaultHeight = defaultItemHeight;
    const existing = this.measuredByKey.get(key);

    if (height === defaultItemHeight) {
      if (!existing) {
        return false;
      }
      this.measuredByKey.delete(key);
      this.mutationVersion += 1;
      return true;
    }

    if (existing && existing.height === height && existing.index === index) {
      return false;
    }

    this.measuredByKey.set(key, { height, index });
    this.mutationVersion += 1;
    return true;
  }

  /**
   * Reconciles stored sparse keys against the current item sequence and
   * rebuilds sorted delta arrays only when entries change or default height
   * changes.
   */
  reconcile(
    count: number,
    getKeyAt: (index: number) => K,
    defaultItemHeight: number
  ): void {
    if (count === 0) {
      if (this.measuredByKey.size > 0 || this.previousFirstKey !== undefined) {
        this.clear();
      }
      this.lastDefaultHeight = defaultItemHeight;
      return;
    }

    const firstKey = getKeyAt(0);
    if (this.measuredByKey.size === 0) {
      this.previousFirstKey = firstKey;
      this.lastDefaultHeight = defaultItemHeight;
      return;
    }

    const lastKey = getKeyAt(count - 1);
    const context: ReconcileContext<K> = {
      count,
      firstKey,
      getKeyAt,
      hasNumericBounds:
        typeof firstKey === "number" &&
        typeof lastKey === "number" &&
        firstKey < lastKey,
      lastKey,
      numericShift:
        typeof firstKey === "number" &&
        typeof this.previousFirstKey === "number"
          ? firstKey - this.previousFirstKey
          : 0,
    };

    let hasChanges =
      this.mutationVersion !== this.builtVersion ||
      defaultItemHeight !== this.lastDefaultHeight;

    for (const [key, record] of this.measuredByKey) {
      // O(1) fast path for appends and same-key replacements.
      if (record.index < count && getKeyAt(record.index) === key) {
        continue;
      }

      const foundIndex = resolveReconciledIndex(key, record.index, context);
      if (foundIndex === -1) {
        this.measuredByKey.delete(key);
      } else {
        record.index = foundIndex;
      }
      hasChanges = true;
    }

    this.previousFirstKey = firstKey;
    this.lastDefaultHeight = defaultItemHeight;

    if (hasChanges) {
      this.rebuildSortedArrays(defaultItemHeight);
    }
  }

  /** Computes total logical scroll height in O(1). */
  getTotalLogicalHeight(count: number, defaultItemHeight: number): number {
    if (count <= 0) {
      return 0;
    }
    this.flushIfDirty(defaultItemHeight);
    return count * defaultItemHeight + this.totalDelta;
  }

  /** Computes the logical top offset of `rowIndex` in O(log M). */
  getLogicalOffset(rowIndex: number, defaultItemHeight: number): number {
    if (rowIndex <= 0) {
      return 0;
    }
    this.flushIfDirty(defaultItemHeight);
    if (this.indices.length === 0) {
      return rowIndex * defaultItemHeight;
    }

    const firstAtOrAfter = lowerBound(this.indices, rowIndex);
    return rowIndex * defaultItemHeight + this.prefixDeltas[firstAtOrAfter];
  }

  /** Finds the first visible row index for `logicalScrollTop` in O(log M). */
  findStartIndex(
    count: number,
    logicalScrollTop: number,
    defaultItemHeight: number
  ): number {
    if (count <= 0 || logicalScrollTop <= 0) {
      return 0;
    }
    this.flushIfDirty(defaultItemHeight);

    const entryCount = this.indices.length;
    if (entryCount === 0) {
      return Math.min(
        count - 1,
        Math.floor(logicalScrollTop / defaultItemHeight)
      );
    }

    // Binary search for the last measured non-default row whose top <= logicalScrollTop.
    let low = 0;
    let high = entryCount - 1;
    let lastBefore = -1;

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const entryTop =
        this.indices[mid] * defaultItemHeight + this.prefixDeltas[mid];
      if (entryTop <= logicalScrollTop) {
        lastBefore = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }

    if (lastBefore === -1) {
      return Math.min(
        count - 1,
        Math.floor(logicalScrollTop / defaultItemHeight)
      );
    }

    const measuredIndex = this.indices[lastBefore];
    const measuredTop =
      measuredIndex * defaultItemHeight + this.prefixDeltas[lastBefore];
    const measuredHeight = defaultItemHeight + this.deltas[lastBefore];

    if (logicalScrollTop < measuredTop + measuredHeight) {
      return measuredIndex;
    }

    const remainingScroll = logicalScrollTop - (measuredTop + measuredHeight);
    const candidate =
      measuredIndex + 1 + Math.floor(remainingScroll / defaultItemHeight);
    return Math.min(count - 1, candidate);
  }

  /** Computes the visible index window `[start, end)` including overscan in O(log M). */
  findVisibleRange(
    count: number,
    logicalScrollTop: number,
    viewportHeight: number,
    defaultItemHeight: number,
    overscan: number
  ): VisibleRange {
    if (count <= 0) {
      return { end: 0, start: 0 };
    }

    const start = this.findStartIndex(
      count,
      logicalScrollTop,
      defaultItemHeight
    );
    const bottomEdge = logicalScrollTop + viewportHeight;
    let end = start;

    if (bottomEdge > this.getLogicalOffset(start, defaultItemHeight)) {
      end = this.findStartIndex(count, bottomEdge, defaultItemHeight);
      if (this.getLogicalOffset(end, defaultItemHeight) < bottomEdge) {
        end += 1;
      }
    }

    return {
      end: Math.min(count, end + overscan),
      start: Math.max(0, start - overscan),
    };
  }

  private flushIfDirty(defaultItemHeight: number): void {
    if (
      this.mutationVersion !== this.builtVersion ||
      defaultItemHeight !== this.lastDefaultHeight
    ) {
      this.rebuildSortedArrays(defaultItemHeight);
    }
  }

  private rebuildSortedArrays(defaultItemHeight: number): void {
    const entries: Array<{ delta: number; index: number }> = [];
    for (const record of this.measuredByKey.values()) {
      const delta = record.height - defaultItemHeight;
      if (delta !== 0) {
        entries.push({ delta, index: record.index });
      }
    }

    entries.sort((first, second) => first.index - second.index);

    const nextIndices: number[] = [];
    const nextDeltas: number[] = [];
    const nextPrefixDeltas: number[] = [0];
    let runningDelta = 0;

    for (const entry of entries) {
      const lastIndex = nextIndices.at(-1);
      if (lastIndex === entry.index) {
        // Keep the latest entry if two keys share the same slot momentarily.
        const previousDelta = nextDeltas.pop() ?? 0;
        runningDelta -= previousDelta;
        runningDelta += entry.delta;
        nextDeltas.push(entry.delta);
        nextPrefixDeltas[nextPrefixDeltas.length - 1] = runningDelta;
        continue;
      }
      nextIndices.push(entry.index);
      nextDeltas.push(entry.delta);
      runningDelta += entry.delta;
      nextPrefixDeltas.push(runningDelta);
    }

    this.indices = nextIndices;
    this.deltas = nextDeltas;
    this.prefixDeltas = nextPrefixDeltas;
    this.totalDelta = runningDelta;
    this.lastDefaultHeight = defaultItemHeight;
    this.builtVersion = this.mutationVersion;
  }
}

function resolveReconciledIndex<K>(
  key: K,
  previousIndex: number,
  context: ReconcileContext<K>
): number {
  const { count, firstKey, getKeyAt, hasNumericBounds, lastKey, numericShift } =
    context;

  if (numericShift !== 0) {
    const shiftedIndex = previousIndex - numericShift;
    if (
      shiftedIndex >= 0 &&
      shiftedIndex < count &&
      getKeyAt(shiftedIndex) === key
    ) {
      return shiftedIndex;
    }
  }

  if (
    hasNumericBounds &&
    typeof key === "number" &&
    key >= (firstKey as number) &&
    key <= (lastKey as number)
  ) {
    return binarySearchNumericKey(count, getKeyAt, key);
  }

  if (count <= LINEAR_RECONCILE_LIMIT) {
    return findKeyLinearly(count, getKeyAt, key);
  }

  return -1;
}

function lowerBound(sortedValues: readonly number[], target: number): number {
  let low = 0;
  let high = sortedValues.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (sortedValues[mid] < target) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

function binarySearchNumericKey<K>(
  count: number,
  getKeyAt: (index: number) => K,
  targetKey: number
): number {
  let low = 0;
  let high = count - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const key = getKeyAt(mid);
    if (typeof key !== "number") {
      return -1;
    }
    if (key === targetKey) {
      return mid;
    }
    if (key < targetKey) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return -1;
}

function findKeyLinearly<K>(
  count: number,
  getKeyAt: (index: number) => K,
  targetKey: K
): number {
  for (let index = 0; index < count; index += 1) {
    if (getKeyAt(index) === targetKey) {
      return index;
    }
  }
  return -1;
}

/**
 * Computes proportional scroll scaling when `totalLogicalHeight` exceeds
 * `MAX_PHYSICAL_SCROLL_HEIGHT`.
 */
export function computeScrollMapping(
  totalLogicalHeight: number,
  clientHeight: number,
  physicalScrollTop: number
): ScrollMapping {
  if (totalLogicalHeight <= MAX_PHYSICAL_SCROLL_HEIGHT) {
    return {
      isScaled: false,
      logicalScrollTop: physicalScrollTop,
      physicalScrollHeight: totalLogicalHeight,
      toPhysicalRowTop: (logicalRowTop) => logicalRowTop,
    };
  }

  const physicalScrollHeight = MAX_PHYSICAL_SCROLL_HEIGHT;
  const maxPhysicalScrollTop = Math.max(0, physicalScrollHeight - clientHeight);
  const maxLogicalScrollTop = Math.max(0, totalLogicalHeight - clientHeight);
  const scrollRatio =
    maxPhysicalScrollTop > 0
      ? Math.min(1, Math.max(0, physicalScrollTop / maxPhysicalScrollTop))
      : 0;
  const logicalScrollTop = scrollRatio * maxLogicalScrollTop;

  return {
    isScaled: true,
    logicalScrollTop,
    physicalScrollHeight,
    toPhysicalRowTop: (logicalRowTop) =>
      physicalScrollTop + (logicalRowTop - logicalScrollTop),
  };
}
