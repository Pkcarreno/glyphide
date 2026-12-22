import type { ConsoleToken } from "@glyphide/quickjs-engine/types";
import { OutputTypeCode } from "@glyphide/rpc-protocol/output-batch";
import type { Accessor } from "solid-js";
import { createMemo, createSignal, untrack } from "solid-js";
import type {
  OutputFormatter,
  RenderedOutput,
} from "../core/engine/output-formatter.ts";
import { defaultFormat } from "../core/engine/output-formatter.ts";
import type { OutputEntry, OutputRowResult } from "../core/models/output.ts";
import type { FlatConsoleItem } from "./console-hierarchy.ts";

/**
 * Default maximum number of decoded and formatted rows kept in the projection LRU cache.
 *
 * @public
 */
export const CONSOLE_PROJECTION_CACHE_CAPACITY = 256;

/**
 * Minimal indexed row source consumed by `createConsoleProjection`.
 *
 * @public
 */
export interface OutputRowSource {
  /** Optional arena generation counter, incremented on clear and dispose. */
  getGeneration?: () => number;
  /** Returns the stable monotonic row ID at `index`, or `-1` when out of bounds. */
  getRowId: (index: number) => number;
  /** Returns the folded repeat count at `index`, or `0` when out of bounds. */
  getRowRepeatCount: (index: number) => number;
  /** Returns the numeric `OutputTypeCode` at `index`, or `-1` when out of bounds. */
  getRowTypeCode: (index: number) => number;
  /** Reactive counter incremented when a compressed cold page finishes decompressing. */
  pageReadyVersion: Accessor<number>;
  /** Reads a single row synchronously, returning a loading sentinel for cold pages. */
  readRow: (index: number) => OutputRowResult | undefined;
  /** Reactive accessor for the retained distinct row count. */
  rowCount: Accessor<number>;
  /** Reactive counter incremented when arena writes flush to subscribers. */
  version: Accessor<number>;
}

/**
 * Loading placeholder returned for a visible row on a compressed cold page.
 *
 * @public
 */
export interface LoadingConsoleItem {
  /** Depth in the group hierarchy. */
  depth: number;
  /** Stable monotonic row identifier from the arena. */
  id: number;
  /** Discriminant indicating cold-page decompression is in progress. */
  status: "loading";
}

/**
 * Fully decoded and formatted visible console item.
 *
 * @public
 */
export interface ReadyConsoleItem extends FlatConsoleItem {
  /** Number of consecutive identical records folded into this row. */
  repeatCount: number;
  /** Discriminant indicating the row is decoded and ready for rendering. */
  status: "ready";
}

/**
 * Discriminated union returned by `ConsoleProjection.getVisibleItem`.
 *
 * @public
 */
export type ConsoleProjectionItem = LoadingConsoleItem | ReadyConsoleItem;

/**
 * Dependencies required to construct a `ConsoleProjection`.
 *
 * @public
 */
export interface ConsoleProjectionDeps {
  /** Maximum decoded rows cached in the LRU cache. Defaults to 256. */
  cacheCapacity?: number;
  /** Optional reactive accessor returning the active engine output formatter. */
  formatter?: Accessor<OutputFormatter | undefined>;
  /** Indexed output arena source. */
  output: OutputRowSource;
}

/**
 * Reactive sparse projection over an indexed output arena.
 * Tracks only group boundary rows, maps visible indices in O(1) without groups
 * or O(log G) with groups, and decodes visible rows lazily with an LRU cache.
 *
 * @public
 */
export interface ConsoleProjection {
  /** Lazily decodes and formats the item at `visibleIndex`. */
  getVisibleItem: (visibleIndex: number) => ConsoleProjectionItem | undefined;
  /** Returns the stable row ID at `visibleIndex` without decoding payload bytes. */
  getVisibleKey: (visibleIndex: number) => number;
  /** Clears all group toggle overrides. */
  reset: () => void;
  /** Toggles the collapsed state of a console group by stable row ID. */
  toggleGroup: (id: number) => void;
  /** Reactive accessor for the total number of currently visible rows. */
  visibleCount: Accessor<number>;
}

type GroupMarkerKind = "group" | "groupCollapsed" | "groupEnd";

interface GroupMarker {
  kind: GroupMarkerKind;
  rowId: number;
}

interface VisibleSegment {
  depth: number;
  isCollapsed: boolean;
  isGroup: boolean;
  length: number;
  rawStart: number;
  visibleStart: number;
}

interface ResolvedVisibleRow {
  depth: number;
  isCollapsed: boolean;
  isGroup: boolean;
  rawIndex: number;
}

interface CachedFormattedRow {
  entry: OutputEntry;
  groupLabel?: ConsoleToken[];
  rendered: RenderedOutput;
}

interface ToggledGroupState {
  generation: number;
  ids: ReadonlySet<number>;
}

interface ProjectionLayout {
  rawCount: number;
  segments: VisibleSegment[];
  trailingDepth: number;
  trailingHidden: boolean;
  visibleCount: number;
}

const EMPTY_TOGGLED_IDS: ReadonlySet<number> = new Set();

function formatEntry(
  entry: OutputEntry,
  formatter: OutputFormatter | undefined
): RenderedOutput {
  const isBypassEntry =
    entry.type === "system" ||
    (entry.type === "error" && typeof entry.data === "string");

  if (isBypassEntry) {
    return defaultFormat(entry);
  }

  return formatter ? formatter.format(entry) : defaultFormat(entry);
}

function resolveGroupMarkerKind(typeCode: number): GroupMarkerKind | null {
  switch (typeCode) {
    case OutputTypeCode.Group:
      return "group";
    case OutputTypeCode.GroupCollapsed:
      return "groupCollapsed";
    case OutputTypeCode.GroupEnd:
      return "groupEnd";
    default:
      return null;
  }
}

function normalizeCacheCapacity(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) {
    return CONSOLE_PROJECTION_CACHE_CAPACITY;
  }
  return Math.floor(value);
}

function binarySearchFirstRowIdAfter(
  output: OutputRowSource,
  count: number,
  targetRowId: number
): number {
  let low = 0;
  let high = count;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (output.getRowId(mid) <= targetRowId) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

function binarySearchRowId(
  output: OutputRowSource,
  count: number,
  targetRowId: number
): number {
  let low = 0;
  let high = count - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const id = output.getRowId(mid);
    if (id === targetRowId) {
      return mid;
    }
    if (id < targetRowId) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return -1;
}

function resolveVisibleRow(
  layout: ProjectionLayout,
  visibleIndex: number
): ResolvedVisibleRow | undefined {
  if (visibleIndex < 0 || visibleIndex >= layout.visibleCount) {
    return undefined;
  }

  // Identity fast path when no group boundary markers exist.
  const { segments } = layout;
  if (segments.length === 0) {
    return {
      depth: 0,
      isCollapsed: false,
      isGroup: false,
      rawIndex: visibleIndex,
    };
  }

  let low = 0;
  let high = segments.length - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const segment = segments[mid];
    const segmentEnd = segment.visibleStart + segment.length;
    if (visibleIndex < segment.visibleStart) {
      high = mid - 1;
    } else if (visibleIndex >= segmentEnd) {
      low = mid + 1;
    } else {
      return {
        depth: segment.depth,
        isCollapsed: segment.isCollapsed,
        isGroup: segment.isGroup,
        rawIndex: segment.rawStart + (visibleIndex - segment.visibleStart),
      };
    }
  }

  return undefined;
}

function buildSegments(
  output: OutputRowSource,
  count: number,
  headRowId: number,
  isContiguousIds: boolean,
  markers: readonly GroupMarker[],
  activeToggledIds: ReadonlySet<number>
): ProjectionLayout {
  if (markers.length === 0) {
    return {
      rawCount: count,
      segments: [],
      trailingDepth: 0,
      trailingHidden: false,
      visibleCount: count,
    };
  }

  const segments: VisibleSegment[] = [];
  const groupStack: Array<{ hidden: boolean; rowId: number }> = [];
  let cursor = 0;
  let visibleCursor = 0;

  const pushNonGroupRun = (runEnd: number): void => {
    const runLength = runEnd - cursor;
    const isParentHidden = groupStack.at(-1)?.hidden ?? false;
    if (runLength > 0 && !isParentHidden) {
      segments.push({
        depth: groupStack.length,
        isCollapsed: false,
        isGroup: false,
        length: runLength,
        rawStart: cursor,
        visibleStart: visibleCursor,
      });
      visibleCursor += runLength;
    }
    cursor = runEnd;
  };

  for (const marker of markers) {
    const rawIndex = isContiguousIds
      ? marker.rowId - headRowId
      : binarySearchRowId(output, count, marker.rowId);
    if (rawIndex < 0 || rawIndex >= count) {
      continue;
    }

    pushNonGroupRun(rawIndex);
    cursor = rawIndex + 1;

    if (marker.kind === "groupEnd") {
      // Tolerate orphaned groupEnd rows left behind after front eviction at depth 0.
      if (groupStack.length > 0) {
        groupStack.pop();
      }
      continue;
    }

    const isParentHidden = groupStack.at(-1)?.hidden ?? false;
    if (isParentHidden) {
      groupStack.push({ hidden: true, rowId: marker.rowId });
      continue;
    }

    const startsCollapsed = marker.kind === "groupCollapsed";
    const isToggled = activeToggledIds.has(marker.rowId);
    const isCollapsed = startsCollapsed ? !isToggled : isToggled;

    segments.push({
      depth: groupStack.length,
      isCollapsed,
      isGroup: true,
      length: 1,
      rawStart: rawIndex,
      visibleStart: visibleCursor,
    });
    visibleCursor += 1;
    groupStack.push({ hidden: isCollapsed, rowId: marker.rowId });
  }

  pushNonGroupRun(count);

  return {
    rawCount: count,
    segments,
    trailingDepth: groupStack.length,
    trailingHidden: groupStack.at(-1)?.hidden ?? false,
    visibleCount: visibleCursor,
  };
}

function pruneEvictedMarkersAndCache(
  markers: GroupMarker[],
  groupMarkerIds: Set<number>,
  rowCache: Map<number, CachedFormattedRow>,
  headRowId: number
): void {
  let dropCount = 0;
  while (dropCount < markers.length && markers[dropCount].rowId < headRowId) {
    const dropped = markers[dropCount];
    if (dropped.kind !== "groupEnd") {
      groupMarkerIds.delete(dropped.rowId);
    }
    dropCount += 1;
  }
  if (dropCount > 0) {
    markers.splice(0, dropCount);
  }

  for (const cachedRowId of rowCache.keys()) {
    if (cachedRowId < headRowId) {
      rowCache.delete(cachedRowId);
    }
  }
}

function resolveScanStartIndex(
  output: OutputRowSource,
  count: number,
  headRowId: number,
  lastTailRowId: number,
  isContiguousIds: boolean,
  didReset: boolean
): number {
  if (didReset) {
    return 0;
  }
  if (isContiguousIds) {
    return Math.max(0, lastTailRowId + 1 - headRowId);
  }
  return binarySearchFirstRowIdAfter(output, count, lastTailRowId);
}

function scanNewGroupMarkers(
  output: OutputRowSource,
  count: number,
  startIndex: number,
  markers: GroupMarker[],
  groupMarkerIds: Set<number>
): boolean {
  let didMarkersChange = false;
  for (let index = startIndex; index < count; index += 1) {
    const markerKind = resolveGroupMarkerKind(output.getRowTypeCode(index));
    if (markerKind === null) {
      continue;
    }
    const rowId = output.getRowId(index);
    markers.push({ kind: markerKind, rowId });
    if (markerKind !== "groupEnd") {
      groupMarkerIds.add(rowId);
    }
    didMarkersChange = true;
  }
  return didMarkersChange;
}

function extendLayoutForAppend(
  prev: ProjectionLayout,
  count: number,
  previousCount: number,
  hasMarkers: boolean
): ProjectionLayout {
  if (count === previousCount) {
    return prev;
  }
  if (!hasMarkers) {
    return {
      rawCount: count,
      segments: [],
      trailingDepth: 0,
      trailingHidden: false,
      visibleCount: count,
    };
  }
  const appendedCount = count - previousCount;
  if (appendedCount <= 0) {
    return prev;
  }
  if (prev.trailingHidden) {
    return { ...prev, rawCount: count };
  }
  const lastSegment = prev.segments.at(-1);
  if (lastSegment && !lastSegment.isGroup) {
    lastSegment.length += appendedCount;
  } else {
    prev.segments.push({
      depth: prev.trailingDepth,
      isCollapsed: false,
      isGroup: false,
      length: appendedCount,
      rawStart: previousCount,
      visibleStart: prev.visibleCount,
    });
  }
  return {
    rawCount: count,
    segments: prev.segments,
    trailingDepth: prev.trailingDepth,
    trailingHidden: false,
    visibleCount: prev.visibleCount + appendedCount,
  };
}

function resolveGroupLabel(
  rendered: RenderedOutput,
  isGroup: boolean
): ConsoleToken[] | undefined {
  if (!isGroup) {
    return undefined;
  }
  return rendered.tokens ? (rendered.tokens as ConsoleToken[]) : [];
}

function buildReadyItem(
  rowId: number,
  cached: CachedFormattedRow,
  resolved: ResolvedVisibleRow,
  repeatCount: number
): ReadyConsoleItem {
  return {
    depth: resolved.depth,
    entry: cached.entry,
    groupLabel: cached.groupLabel,
    id: rowId,
    isCollapsed: resolved.isCollapsed,
    isGroup: resolved.isGroup,
    rendered: cached.rendered,
    repeatCount,
    status: "ready",
  };
}

/**
 * Creates a reactive sparse `ConsoleProjection` backed by an indexed output
 * arena and a bounded LRU cache for lazily decoded and formatted rows.
 */
export function createConsoleProjection(
  deps: ConsoleProjectionDeps
): ConsoleProjection {
  const cacheCapacity = normalizeCacheCapacity(deps.cacheCapacity);
  const rowCache = new Map<number, CachedFormattedRow>();
  const markers: GroupMarker[] = [];
  const groupMarkerIds = new Set<number>();

  let lastFormatter: OutputFormatter | undefined;
  let lastGeneration = -1;
  let lastHeadRowId = -1;
  let lastRowCount = 0;
  let lastTailRowId = -1;
  let lastToggledIds: ReadonlySet<number> | null = null;

  const [toggledState, setToggledState] = createSignal<ToggledGroupState>({
    generation: 0,
    ids: new Set<number>(),
  });

  function clearInternalState(generation: number): void {
    markers.length = 0;
    groupMarkerIds.clear();
    rowCache.clear();
    lastGeneration = generation;
    lastHeadRowId = -1;
    lastRowCount = 0;
    lastTailRowId = -1;
    lastToggledIds = null;
  }

  function hasArenaReset(
    generation: number,
    count: number,
    headRowId: number,
    tailRowId: number
  ): boolean {
    if (generation !== lastGeneration || lastRowCount === 0) {
      return true;
    }
    if (headRowId < lastHeadRowId || tailRowId < lastTailRowId) {
      return true;
    }
    return (
      count < lastRowCount &&
      headRowId === lastHeadRowId &&
      tailRowId === lastTailRowId
    );
  }

  function writeLruCache(rowId: number, value: CachedFormattedRow): void {
    rowCache.set(rowId, value);
    while (rowCache.size > cacheCapacity) {
      const oldestKey = rowCache.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      rowCache.delete(oldestKey);
    }
  }

  function resetMarkersForReload(generation: number, headRowId: number): void {
    markers.length = 0;
    groupMarkerIds.clear();
    if (generation !== lastGeneration || headRowId < lastHeadRowId) {
      rowCache.clear();
    }
  }

  function scanAppendedMarkers(
    count: number,
    headRowId: number,
    tailRowId: number,
    isContiguousIds: boolean,
    didReset: boolean
  ): boolean {
    if (!didReset && tailRowId <= lastTailRowId) {
      return false;
    }
    const startIndex = resolveScanStartIndex(
      deps.output,
      count,
      headRowId,
      lastTailRowId,
      isContiguousIds,
      didReset
    );
    return scanNewGroupMarkers(
      deps.output,
      count,
      startIndex,
      markers,
      groupMarkerIds
    );
  }

  const projectionLayout = createMemo<ProjectionLayout>((prev) => {
    deps.output.version();
    const count = deps.output.rowCount();
    const generation = deps.output.getGeneration?.() ?? 0;
    const toggled = toggledState();
    const activeToggledIds =
      toggled.generation === generation ? toggled.ids : EMPTY_TOGGLED_IDS;

    if (count === 0) {
      clearInternalState(generation);
      lastToggledIds = activeToggledIds;
      return {
        rawCount: 0,
        segments: [],
        trailingDepth: 0,
        trailingHidden: false,
        visibleCount: 0,
      };
    }

    const headRowId = deps.output.getRowId(0);
    const tailRowId = deps.output.getRowId(count - 1);
    const didReset = hasArenaReset(generation, count, headRowId, tailRowId);

    if (didReset) {
      resetMarkersForReload(generation, headRowId);
    }

    const didFrontEvict = !didReset && headRowId > lastHeadRowId;
    if (didFrontEvict) {
      pruneEvictedMarkersAndCache(markers, groupMarkerIds, rowCache, headRowId);
    }

    const isContiguousIds =
      headRowId >= 0 &&
      tailRowId >= headRowId &&
      tailRowId - headRowId === count - 1;
    const didMarkersChange = scanAppendedMarkers(
      count,
      headRowId,
      tailRowId,
      isContiguousIds,
      didReset
    );
    const didTogglesChange = activeToggledIds !== lastToggledIds;
    const previousCount = lastRowCount;

    lastGeneration = generation;
    lastHeadRowId = headRowId;
    lastRowCount = count;
    lastTailRowId = tailRowId;
    lastToggledIds = activeToggledIds;

    const canExtendAppend =
      prev !== undefined &&
      !didReset &&
      !didFrontEvict &&
      !didMarkersChange &&
      !didTogglesChange;
    if (canExtendAppend) {
      return extendLayoutForAppend(
        prev,
        count,
        previousCount,
        markers.length > 0
      );
    }

    return buildSegments(
      deps.output,
      count,
      headRowId,
      isContiguousIds,
      markers,
      activeToggledIds
    );
  });

  const visibleCount = createMemo(() => projectionLayout().visibleCount);

  function getVisibleKey(visibleIndex: number): number {
    const resolved = resolveVisibleRow(projectionLayout(), visibleIndex);
    if (!resolved) {
      return -1;
    }
    return deps.output.getRowId(resolved.rawIndex);
  }

  function getVisibleItem(
    visibleIndex: number
  ): ConsoleProjectionItem | undefined {
    // Track arena version so duplicate folds update repeatCount without forcing layout rebuilds.
    deps.output.version();
    const activeFormatter = deps.formatter?.();
    if (activeFormatter !== lastFormatter) {
      rowCache.clear();
      lastFormatter = activeFormatter;
    }

    const resolved = resolveVisibleRow(projectionLayout(), visibleIndex);
    if (!resolved) {
      return undefined;
    }

    const rowId = deps.output.getRowId(resolved.rawIndex);
    if (rowId === -1) {
      return undefined;
    }

    const cached = rowCache.get(rowId);
    if (cached) {
      rowCache.delete(rowId);
      rowCache.set(rowId, cached);
      const repeatCount = Math.max(
        1,
        deps.output.getRowRepeatCount(resolved.rawIndex)
      );
      return buildReadyItem(rowId, cached, resolved, repeatCount);
    }

    const row = deps.output.readRow(resolved.rawIndex);
    if (!row) {
      return undefined;
    }

    if (row.status === "loading") {
      // Subscribe only loading rows so unrelated visible rows skip re-rendering when a page warms.
      deps.output.pageReadyVersion();
      return { depth: resolved.depth, id: row.id, status: "loading" };
    }

    const entry: OutputEntry = {
      data: row.data,
      id: row.id,
      repeatCount: row.repeatCount,
      timestamp: row.timestamp,
      type: row.type,
    };
    const rendered = formatEntry(entry, activeFormatter);
    const formattedRow: CachedFormattedRow = {
      entry,
      groupLabel: resolveGroupLabel(rendered, resolved.isGroup),
      rendered,
    };

    writeLruCache(row.id, formattedRow);
    return buildReadyItem(row.id, formattedRow, resolved, row.repeatCount);
  }

  function toggleGroup(id: number): void {
    untrack(projectionLayout);
    if (!groupMarkerIds.has(id)) {
      return;
    }

    const generation = untrack(() => deps.output.getGeneration?.() ?? 0);
    const current = untrack(toggledState);
    const nextIds =
      current.generation === generation
        ? new Set(current.ids)
        : new Set<number>();

    if (nextIds.has(id)) {
      nextIds.delete(id);
    } else {
      nextIds.add(id);
    }
    setToggledState({ generation, ids: nextIds });
  }

  function reset(): void {
    const generation = untrack(() => deps.output.getGeneration?.() ?? 0);
    const current = untrack(toggledState);
    if (current.generation === generation && current.ids.size === 0) {
      return;
    }
    setToggledState({ generation, ids: new Set<number>() });
  }

  return {
    getVisibleItem,
    getVisibleKey,
    reset,
    toggleGroup,
    visibleCount,
  };
}
