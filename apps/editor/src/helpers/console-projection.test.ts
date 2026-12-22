import type { ConsoleToken } from "@glyphide/quickjs-engine/types";
import { OutputTypeCode } from "@glyphide/rpc-protocol/output-batch";
import { createEffect, createRoot, createSignal, flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import type {
  ConsoleVariant,
  OutputFormatter,
} from "../core/engine/output-formatter.ts";
import type { OutputEntry, OutputRowResult } from "../core/models/output.ts";
import { createOutputModel } from "../core/models/output.ts";
import type {
  ConsoleProjectionItem,
  OutputRowSource,
  ReadyConsoleItem,
} from "./console-projection.ts";
import {
  CONSOLE_PROJECTION_CACHE_CAPACITY,
  createConsoleProjection,
} from "./console-projection.ts";

interface MockRowSpec {
  data: unknown;
  id: number;
  repeatCount?: number;
  status?: "loading" | "ready";
  timestamp?: number;
  type: string;
}

function resolveMockTypeCode(type: string): number {
  switch (type) {
    case "log":
      return OutputTypeCode.Log;
    case "warn":
      return OutputTypeCode.Warn;
    case "error":
      return OutputTypeCode.Error;
    case "info":
      return OutputTypeCode.Info;
    case "debug":
      return OutputTypeCode.Debug;
    case "table":
      return OutputTypeCode.Table;
    case "group":
      return OutputTypeCode.Group;
    case "groupCollapsed":
      return OutputTypeCode.GroupCollapsed;
    case "groupEnd":
      return OutputTypeCode.GroupEnd;
    case "system":
      return OutputTypeCode.System;
    default:
      return OutputTypeCode.Custom;
  }
}

function createMockOutputSource(initialRows: MockRowSpec[] = []) {
  let rows = [...initialRows];
  let generation = 0;
  const [rowCount, setRowCount] = createSignal(rows.length);
  const [version, setVersion] = createSignal(0);
  const [pageReadyVersion, setPageReadyVersion] = createSignal(0);
  const readRowSpy = vi.fn((index: number): OutputRowResult | undefined => {
    const row = rows[index];
    if (!row) {
      return undefined;
    }
    if (row.status === "loading") {
      return { id: row.id, status: "loading" };
    }
    return {
      data: row.data,
      id: row.id,
      repeatCount: row.repeatCount ?? 1,
      status: "ready",
      timestamp: row.timestamp ?? row.id * 10,
      type: row.type,
    };
  });

  const source: OutputRowSource = {
    getGeneration: () => generation,
    getRowId: (index) => rows[index]?.id ?? -1,
    getRowRepeatCount: (index) => rows[index]?.repeatCount ?? 0,
    getRowTypeCode: (index) => {
      const row = rows[index];
      return row ? resolveMockTypeCode(row.type) : -1;
    },
    pageReadyVersion,
    readRow: readRowSpy,
    rowCount,
    version,
  };

  function setRows(nextRows: MockRowSpec[]) {
    rows = [...nextRows];
    setRowCount(rows.length);
    setVersion((prev) => prev + 1);
    flush();
  }

  function clear() {
    generation += 1;
    rows = [];
    setRowCount(0);
    setVersion((prev) => prev + 1);
    flush();
  }

  function bumpPageReady(nextRows?: MockRowSpec[]) {
    if (nextRows) {
      rows = [...nextRows];
    }
    setPageReadyVersion((prev) => prev + 1);
    flush();
  }

  function bumpRepeatCount(index: number, repeatCount: number) {
    const target = rows[index];
    if (!target) {
      return;
    }
    rows[index] = { ...target, repeatCount };
    setVersion((prev) => prev + 1);
    flush();
  }

  return {
    bumpPageReady,
    bumpRepeatCount,
    clear,
    readRowSpy,
    setRows,
    source,
  };
}

function createTokenFormatter(
  spy?: (entry: OutputEntry) => void
): OutputFormatter {
  return {
    format(entry) {
      spy?.(entry);
      if (Array.isArray(entry.data)) {
        return {
          tokens: entry.data as ConsoleToken[],
          variant: entry.type as ConsoleVariant,
        };
      }
      return {
        text: String(entry.data ?? ""),
        variant: entry.type as ConsoleVariant,
      };
    },
  };
}

function expectReady(
  item: ConsoleProjectionItem | undefined
): ReadyConsoleItem {
  if (item?.status !== "ready") {
    throw new Error(`Expected ready item, got ${JSON.stringify(item)}`);
  }
  return item;
}

function readAllVisible(projection: {
  getVisibleItem: (index: number) => ConsoleProjectionItem | undefined;
  visibleCount: () => number;
}): ConsoleProjectionItem[] {
  const result: ConsoleProjectionItem[] = [];
  const count = projection.visibleCount();
  for (let index = 0; index < count; index += 1) {
    const item = projection.getVisibleItem(index);
    if (item) {
      result.push(item);
    }
  }
  return result;
}

function waitForFrame(): Promise<void> {
  return new Promise((resolveFrame) => {
    requestAnimationFrame(() => resolveFrame());
  });
}

describe("createConsoleProjection", () => {
  it("exports a 256-row default LRU cache capacity", () => {
    expect(CONSOLE_PROJECTION_CACHE_CAPACITY).toBe(256);
  });

  it("maps flat rows in O(1) and decodes/formats only requested visible rows lazily", async () => {
    const formatSpy = vi.fn();
    const formatter = createTokenFormatter(formatSpy);
    const model = createOutputModel();

    for (let index = 0; index < 1000; index += 1) {
      model.appendEntry("log", `row-${index}`);
    }
    await waitForFrame();
    flush();

    let dispose!: () => void;
    const projection = createRoot((disposeRoot) => {
      dispose = disposeRoot;
      return createConsoleProjection({
        formatter: () => formatter,
        output: model,
      });
    });

    expect(projection.visibleCount()).toBe(1000);
    expect(formatSpy).not.toHaveBeenCalled();
    expect(projection.getVisibleKey(750)).toBe(750);
    expect(projection.getVisibleKey(-1)).toBe(-1);
    expect(projection.getVisibleKey(1000)).toBe(-1);
    expect(formatSpy).not.toHaveBeenCalled();

    const item = expectReady(projection.getVisibleItem(750));
    expect(item.id).toBe(750);
    expect(item.depth).toBe(0);
    expect(item.rendered).toEqual({ text: "row-750", variant: "log" });
    expect(formatSpy).toHaveBeenCalledTimes(1);

    dispose();
    model.dispose();
  });

  it("bypasses formatter for system and string error entries and falls back to defaultFormat when no formatter is provided", () => {
    const formatSpy = vi.fn();
    const formatter = createTokenFormatter(formatSpy);
    const { source } = createMockOutputSource([
      { data: "Engine ready.", id: 0, type: "system" },
      { data: "ReferenceError: x is not defined", id: 1, type: "error" },
      {
        data: [{ message: "Boom", name: "TypeError", type: "error" }],
        id: 2,
        type: "error",
      },
      { data: [{ type: "number", value: 42 }], id: 3, type: "log" },
    ]);

    let disposeCustom!: () => void;
    const custom = createRoot((disposeRoot) => {
      disposeCustom = disposeRoot;
      return createConsoleProjection({
        formatter: () => formatter,
        output: source,
      });
    });

    const items = readAllVisible(custom).map(expectReady);
    expect(items).toHaveLength(4);
    expect(items[0].rendered).toEqual({
      text: "Engine ready.",
      variant: "system",
    });
    expect(items[1].rendered).toEqual({
      text: "ReferenceError: x is not defined",
      variant: "error",
    });
    expect(items[2].rendered).toEqual({
      tokens: [{ message: "Boom", name: "TypeError", type: "error" }],
      variant: "error",
    });
    expect(items[3].rendered).toEqual({
      tokens: [{ type: "number", value: 42 }],
      variant: "log",
    });
    expect(formatSpy).toHaveBeenCalledTimes(2);
    disposeCustom();

    let disposeFallback!: () => void;
    const fallback = createRoot((disposeRoot) => {
      disposeFallback = disposeRoot;
      return createConsoleProjection({ output: source });
    });
    expect(expectReady(fallback.getVisibleItem(3)).rendered).toEqual({
      text: "[object Object]",
      variant: "log",
    });
    disposeFallback();
  });

  it("caches formatted rows in a bounded LRU cache and refreshes recency on reads", () => {
    const formatSpy = vi.fn();
    const formatter = createTokenFormatter(formatSpy);
    const { source } = createMockOutputSource([
      { data: "zero", id: 0, type: "log" },
      { data: "one", id: 1, type: "log" },
      { data: "two", id: 2, type: "log" },
      { data: "three", id: 3, type: "log" },
    ]);

    let dispose!: () => void;
    const projection = createRoot((disposeRoot) => {
      dispose = disposeRoot;
      return createConsoleProjection({
        cacheCapacity: 3,
        formatter: () => formatter,
        output: source,
      });
    });

    const firstZero = expectReady(projection.getVisibleItem(0));
    const firstOne = expectReady(projection.getVisibleItem(1));
    expectReady(projection.getVisibleItem(2));
    expect(formatSpy).toHaveBeenCalledTimes(3);

    // Repeat read hits cache and refreshes row 0 as most recently used.
    const cachedZero = expectReady(projection.getVisibleItem(0));
    expect(cachedZero.rendered).toBe(firstZero.rendered);
    expect(formatSpy).toHaveBeenCalledTimes(3);

    // Adding row 3 evicts row 1 (least recently used), keeping row 0 cached.
    expectReady(projection.getVisibleItem(3));
    expect(formatSpy).toHaveBeenCalledTimes(4);

    expect(expectReady(projection.getVisibleItem(0)).rendered).toBe(
      firstZero.rendered
    );
    expect(formatSpy).toHaveBeenCalledTimes(4);

    const refetchedOne = expectReady(projection.getVisibleItem(1));
    expect(refetchedOne.rendered).not.toBe(firstOne.rendered);
    expect(formatSpy).toHaveBeenCalledTimes(5);

    dispose();
  });

  it("propagates live repeatCount updates without re-decoding or replacing cached rendered identity", () => {
    const formatSpy = vi.fn();
    const formatter = createTokenFormatter(formatSpy);
    const mock = createMockOutputSource([
      { data: "ping", id: 0, repeatCount: 1, type: "log" },
    ]);

    let dispose!: () => void;
    const projection = createRoot((disposeRoot) => {
      dispose = disposeRoot;
      return createConsoleProjection({
        formatter: () => formatter,
        output: mock.source,
      });
    });

    const initial = expectReady(projection.getVisibleItem(0));
    expect(initial.repeatCount).toBe(1);
    expect(mock.readRowSpy).toHaveBeenCalledTimes(1);
    expect(formatSpy).toHaveBeenCalledTimes(1);

    mock.bumpRepeatCount(0, 7);

    const updated = expectReady(projection.getVisibleItem(0));
    expect(updated.repeatCount).toBe(7);
    expect(updated.rendered).toBe(initial.rendered);
    expect(mock.readRowSpy).toHaveBeenCalledTimes(1);
    expect(formatSpy).toHaveBeenCalledTimes(1);

    dispose();
  });

  it("returns loading sentinels without caching them and resolves reactively on pageReadyVersion", () => {
    const formatter = createTokenFormatter();
    const mock = createMockOutputSource([
      { data: "cold", id: 0, status: "loading", type: "log" },
    ]);

    const observed: Array<ConsoleProjectionItem | undefined> = [];
    let dispose!: () => void;
    const projection = createRoot((disposeRoot) => {
      dispose = disposeRoot;
      const created = createConsoleProjection({
        formatter: () => formatter,
        output: mock.source,
      });
      createEffect(
        () => created.getVisibleItem(0),
        (item) => {
          observed.push(item);
        }
      );
      return created;
    });

    flush();
    expect(observed[0]).toEqual({ depth: 0, id: 0, status: "loading" });

    mock.bumpPageReady([
      { data: "warmed", id: 0, status: "ready", type: "log" },
    ]);

    const latest = expectReady(observed.at(-1));
    expect(latest.rendered).toEqual({ text: "warmed", variant: "log" });
    expect(expectReady(projection.getVisibleItem(0)).rendered).toEqual({
      text: "warmed",
      variant: "log",
    });

    dispose();
  });

  it("handles sparse groups, groupCollapsed, nested toggles, sibling identity, and reset", () => {
    const formatter = createTokenFormatter();
    const mock = createMockOutputSource([
      { data: [{ type: "string", value: "Outer" }], id: 10, type: "group" },
      { data: "outer-log", id: 11, type: "log" },
      { data: [{ type: "string", value: "Inner" }], id: 12, type: "group" },
      { data: "inner-log", id: 13, type: "log" },
      { data: undefined, id: 14, type: "groupEnd" },
      { data: undefined, id: 15, type: "groupEnd" },
      {
        data: [{ type: "string", value: "Collapsed" }],
        id: 16,
        type: "groupCollapsed",
      },
      { data: "secret", id: 17, type: "log" },
      { data: undefined, id: 18, type: "groupEnd" },
      { data: "top-log", id: 19, type: "log" },
    ]);

    let dispose!: () => void;
    const projection = createRoot((disposeRoot) => {
      dispose = disposeRoot;
      return createConsoleProjection({
        formatter: () => formatter,
        output: mock.source,
      });
    });

    const initial = readAllVisible(projection).map(expectReady);
    expect(
      initial.map((item) => [item.id, item.depth, item.isCollapsed])
    ).toEqual([
      [10, 0, false],
      [11, 1, false],
      [12, 1, false],
      [13, 2, false],
      [16, 0, true],
      [19, 0, false],
    ]);

    const topLogRendered = initial[5].rendered;

    // Collapse inner group.
    projection.toggleGroup(12);
    flush();
    expect(readAllVisible(projection).map((item) => item.id)).toEqual([
      10, 11, 12, 16, 19,
    ]);

    // Collapse outer group; inner hides too.
    projection.toggleGroup(10);
    flush();
    expect(readAllVisible(projection).map((item) => item.id)).toEqual([
      10, 16, 19,
    ]);

    // Expand outer group; inner stays collapsed.
    projection.toggleGroup(10);
    flush();
    const afterOuterReopen = readAllVisible(projection).map(expectReady);
    expect(afterOuterReopen.map((item) => item.id)).toEqual([
      10, 11, 12, 16, 19,
    ]);
    expect(afterOuterReopen[2].isCollapsed).toBe(true);
    expect(afterOuterReopen[4].rendered).toBe(topLogRendered);

    // Expand groupCollapsed.
    projection.toggleGroup(16);
    flush();
    expect(readAllVisible(projection).map((item) => item.id)).toEqual([
      10, 11, 12, 16, 17, 19,
    ]);

    // Unknown id is a safe no-op.
    projection.toggleGroup(999);
    flush();
    expect(projection.visibleCount()).toBe(6);

    // Reset restores defaults.
    projection.reset();
    flush();
    expect(
      readAllVisible(projection)
        .map(expectReady)
        .map((item) => [item.id, item.isCollapsed])
    ).toEqual([
      [10, false],
      [11, false],
      [12, false],
      [13, false],
      [16, true],
      [19, false],
    ]);

    dispose();
  });

  it("tolerates orphaned groupEnd markers at depth 0 after front eviction and prevents leaked toggles", () => {
    const formatter = createTokenFormatter();
    const mock = createMockOutputSource([
      { data: [{ type: "string", value: "A" }], id: 0, type: "group" },
      { data: "inside-a", id: 1, type: "log" },
      { data: undefined, id: 2, type: "groupEnd" },
      { data: [{ type: "string", value: "B" }], id: 3, type: "group" },
      { data: "inside-b", id: 4, type: "log" },
      { data: undefined, id: 5, type: "groupEnd" },
    ]);

    let dispose!: () => void;
    const projection = createRoot((disposeRoot) => {
      dispose = disposeRoot;
      return createConsoleProjection({
        formatter: () => formatter,
        output: mock.source,
      });
    });

    projection.toggleGroup(0);
    flush();
    expect(readAllVisible(projection).map((item) => item.id)).toEqual([
      0, 3, 4,
    ]);

    // Evict group A and its log, leaving orphaned groupEnd (id: 2) before group B.
    mock.setRows([
      { data: undefined, id: 2, type: "groupEnd" },
      { data: [{ type: "string", value: "B" }], id: 3, type: "group" },
      { data: "inside-b", id: 4, type: "log" },
      { data: undefined, id: 5, type: "groupEnd" },
      { data: "after-b", id: 6, type: "log" },
    ]);

    const afterEvict = readAllVisible(projection).map(expectReady);
    expect(
      afterEvict.map((item) => [item.id, item.depth, item.isCollapsed])
    ).toEqual([
      [3, 0, false],
      [4, 1, false],
      [6, 0, false],
    ]);

    dispose();
  });

  it("omits incremental appends inside collapsed groups and appends outside after groupEnd", () => {
    const formatter = createTokenFormatter();
    const mock = createMockOutputSource([
      {
        data: [{ type: "string", value: "Collapsed" }],
        id: 0,
        type: "groupCollapsed",
      },
      { data: "hidden-1", id: 1, type: "log" },
    ]);

    let dispose!: () => void;
    const projection = createRoot((disposeRoot) => {
      dispose = disposeRoot;
      return createConsoleProjection({
        formatter: () => formatter,
        output: mock.source,
      });
    });

    expect(projection.visibleCount()).toBe(1);

    mock.setRows([
      {
        data: [{ type: "string", value: "Collapsed" }],
        id: 0,
        type: "groupCollapsed",
      },
      { data: "hidden-1", id: 1, type: "log" },
      { data: "hidden-2", id: 2, type: "log" },
    ]);
    expect(projection.visibleCount()).toBe(1);

    mock.setRows([
      {
        data: [{ type: "string", value: "Collapsed" }],
        id: 0,
        type: "groupCollapsed",
      },
      { data: "hidden-1", id: 1, type: "log" },
      { data: "hidden-2", id: 2, type: "log" },
      { data: undefined, id: 3, type: "groupEnd" },
      { data: "visible-after", id: 4, type: "log" },
    ]);
    const items = readAllVisible(projection).map(expectReady);
    expect(items.map((item) => [item.id, item.depth])).toEqual([
      [0, 0],
      [4, 0],
    ]);

    dispose();
  });

  it("invalidates LRU cache on arena clear + repopulate and when the formatter changes", () => {
    const firstFormatter = createTokenFormatter();
    const secondFormatter: OutputFormatter = {
      format: (entry) => ({
        text: `ALT:${String(entry.data)}`,
        variant: entry.type as ConsoleVariant,
      }),
    };
    const [formatter, setFormatter] =
      createSignal<OutputFormatter>(firstFormatter);
    const mock = createMockOutputSource([
      { data: "old-zero", id: 0, type: "log" },
    ]);

    let dispose!: () => void;
    const projection = createRoot((disposeRoot) => {
      dispose = disposeRoot;
      return createConsoleProjection({
        formatter,
        output: mock.source,
      });
    });

    expect(expectReady(projection.getVisibleItem(0)).rendered.text).toBe(
      "old-zero"
    );

    // Clear and repopulate with the same rowId = 0; generation bump prevents stale cache hit.
    mock.clear();
    mock.setRows([{ data: "new-zero", id: 0, type: "log" }]);
    expect(expectReady(projection.getVisibleItem(0)).rendered.text).toBe(
      "new-zero"
    );

    // Swapping formatter invalidates cache.
    setFormatter(secondFormatter);
    flush();
    expect(expectReady(projection.getVisibleItem(0)).rendered.text).toBe(
      "ALT:new-zero"
    );

    dispose();
  });
});
