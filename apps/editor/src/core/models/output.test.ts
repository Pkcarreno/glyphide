import { DEFAULT_MAX_OUTPUT_MEMORY_BYTES } from "@glyphide/rpc-protocol/constants";
import {
  encodeOutputBatch,
  OutputEncoding,
} from "@glyphide/rpc-protocol/output-batch";
import { waitFor } from "@solidjs/testing-library";
import { createEffect, createRoot, flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import {
  createOutputModel,
  DEFAULT_HOT_PAGE_CACHE_CAPACITY,
  OUTPUT_PAGE_SIZE_BYTES,
} from "./output.ts";

describe("OutputModel (paged binary arena)", () => {
  it("initializes empty with default arena constants and byte budget", () => {
    expect(OUTPUT_PAGE_SIZE_BYTES).toBe(256 * 1024);
    expect(DEFAULT_HOT_PAGE_CACHE_CAPACITY).toBe(8);

    const model = createOutputModel();
    expect(model.rowCount()).toBe(0);
    expect(model.version()).toBe(0);
    expect(model.pageReadyVersion()).toBe(0);
    expect(model.entries()).toEqual([]);
    expect(model.readRow(0)).toBeUndefined();
    expect(model.getRowId(0)).toBe(-1);
    expect(model.getRowTypeCode(0)).toBe(-1);
    expect(model.getRowRepeatCount(0)).toBe(0);
    expect(model.stats()).toEqual({
      evictedEntries: 0,
      maxMemoryBytes: DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
      retainedEntries: 0,
      usedBytes: 0,
    });
    model.dispose();
  });

  it("ingests ENGINE.OUTPUT_BATCH records and coalesces reactive updates per frame", async () => {
    const model = createOutputModel();
    const snapshots: Array<{
      retained: number;
      rowCount: number;
      version: number;
    }> = [];

    const stop = createRoot((dispose) => {
      createEffect(
        () => ({
          retained: model.stats().retainedEntries,
          rowCount: model.rowCount(),
          version: model.version(),
        }),
        (snapshot) => {
          snapshots.push(snapshot);
        }
      );
      return dispose;
    });
    flush();
    snapshots.length = 0;

    const batch = encodeOutputBatch(
      [
        {
          encoding: OutputEncoding.PlainUtf8Text,
          text: "hello stdout",
          timestampMs: 1000,
          type: "stdout",
        },
        {
          encoding: OutputEncoding.BinaryPrimitiveTokens,
          timestampMs: 1005,
          type: "log",
          values: [
            "inner",
            40,
            -0,
            Number.NaN,
            Number.POSITIVE_INFINITY,
            9007199254740993n,
            true,
            false,
            null,
            undefined,
            "",
            "λ",
          ],
        },
        {
          encoding: OutputEncoding.RawQuickJsJsonTokens,
          json: JSON.stringify([
            { type: "object", properties: { a: { type: "number", value: 1 } } },
          ]),
          timestampMs: 1010,
          type: "log",
        },
        {
          encoding: OutputEncoding.PlainUtf8Text,
          text: "custom payload",
          timestampMs: 1015,
          type: "print",
        },
      ],
      1000
    );

    model.appendBatch(batch);
    model.appendBatch(
      encodeOutputBatch(
        [
          {
            encoding: OutputEncoding.PlainUtf8Text,
            text: "second batch",
            timestampMs: 1020,
            type: "stderr",
          },
        ],
        1020
      )
    );

    // Updates coalesce until the animation frame runs.
    expect(model.rowCount()).toBe(0);

    await waitFor(() => {
      expect(snapshots).toEqual([{ retained: 5, rowCount: 5, version: 1 }]);
    });

    expect(model.readRow(0)).toEqual({
      data: "hello stdout",
      id: 0,
      repeatCount: 1,
      status: "ready",
      timestamp: 1000,
      type: "stdout",
    });

    const row1 = model.readRow(1);
    if (row1?.status !== "ready") {
      throw new Error("Expected row 1 to be ready");
    }
    expect(row1.id).toBe(1);
    expect(row1.type).toBe("log");
    expect(row1.timestamp).toBe(1005);
    expect(row1.repeatCount).toBe(1);
    const tokens = row1.data as Array<{ type: string; value?: unknown }>;
    expect(tokens[0]).toEqual({ type: "string", value: "inner" });
    expect(tokens[1]).toEqual({ type: "number", value: 40 });
    expect(Object.is(tokens[2].value, -0)).toBe(true);
    expect(Number.isNaN(tokens[3].value)).toBe(true);
    expect(tokens[4]).toEqual({
      type: "number",
      value: Number.POSITIVE_INFINITY,
    });
    expect(tokens[5]).toEqual({ type: "bigint", value: "9007199254740993" });
    expect(tokens[6]).toEqual({ type: "boolean", value: true });
    expect(tokens[7]).toEqual({ type: "boolean", value: false });
    expect(tokens[8]).toEqual({ type: "null" });
    expect(tokens[9]).toEqual({ type: "undefined" });
    expect(tokens[10]).toEqual({ type: "string", value: "" });
    expect(tokens[11]).toEqual({ type: "string", value: "λ" });

    expect(model.readRow(2)).toEqual({
      data: [
        { properties: { a: { type: "number", value: 1 } }, type: "object" },
      ],
      id: 2,
      repeatCount: 1,
      status: "ready",
      timestamp: 1010,
      type: "log",
    });

    expect(model.readRow(3)).toEqual({
      data: "custom payload",
      id: 3,
      repeatCount: 1,
      status: "ready",
      timestamp: 1015,
      type: "print",
    });

    expect(model.readRow(4)).toEqual({
      data: "second batch",
      id: 4,
      repeatCount: 1,
      status: "ready",
      timestamp: 1020,
      type: "stderr",
    });

    expect(model.stats().usedBytes).toBeGreaterThan(0);

    stop();
    model.dispose();
  });

  it("ignores empty and malformed batches without mutating state", async () => {
    const model = createOutputModel();
    const emptyBatch = encodeOutputBatch([], 0);
    model.appendBatch(emptyBatch);

    const malformed = {
      buffer: new ArrayBuffer(16),
      byteLength: 16,
      count: 1,
    };
    model.appendBatch(malformed);

    model.appendEntry("log", "valid");
    await waitFor(() => {
      expect(model.rowCount()).toBe(1);
    });
    expect(model.readRow(0)).toMatchObject({
      data: "valid",
      id: 0,
      type: "log",
    });
    model.dispose();
  });

  it("encodes single host entries including strings, arrays, undefined, non-finite numbers, and circular fallbacks", async () => {
    const model = createOutputModel();
    const circular: Record<string, unknown> = { name: "loop" };
    circular.self = circular;

    model.appendEntry("system", "Engine ready.");
    model.appendEntry("log", [{ type: "number", value: 42 }]);
    model.appendEntry("groupEnd", undefined);
    model.appendEntry("log", Number.POSITIVE_INFINITY);
    model.appendEntry("log", circular);
    model.appendEntry("log", () => "fn");

    await waitFor(() => {
      expect(model.rowCount()).toBe(6);
    });

    expect(model.readRow(0)).toMatchObject({
      data: "Engine ready.",
      type: "system",
    });
    expect(model.readRow(1)).toMatchObject({
      data: [{ type: "number", value: 42 }],
      type: "log",
    });
    expect(model.readRow(2)).toMatchObject({
      data: undefined,
      type: "groupEnd",
    });
    expect(model.readRow(3)).toMatchObject({ data: "Infinity", type: "log" });
    expect(model.readRow(4)).toMatchObject({
      data: "[object Object]",
      type: "log",
    });
    expect(model.readRow(5)).toMatchObject({
      data: '() => "fn"',
      type: "log",
    });
    model.dispose();
  });

  it("folds consecutive identical non-group logs without allocating extra payload bytes and excludes group markers", async () => {
    const model = createOutputModel({ pageSizeBytes: 1024 });

    model.appendBatch(
      encodeOutputBatch([
        {
          encoding: OutputEncoding.PlainUtf8Text,
          text: "ping",
          timestampMs: 100,
          type: "log",
        },
        {
          encoding: OutputEncoding.PlainUtf8Text,
          text: "ping",
          timestampMs: 101,
          type: "log",
        },
      ])
    );
    await waitFor(() => {
      expect(model.rowCount()).toBe(1);
    });
    const usedAfterTwoPings = model.stats().usedBytes;

    // Cross-batch fold should reuse the same row and add zero bytes.
    model.appendEntry("log", "ping");
    model.appendEntry("log", "ping");
    await waitFor(() => {
      expect(model.stats().retainedEntries).toBe(4);
    });
    expect(model.rowCount()).toBe(1);
    expect(model.getRowRepeatCount(0)).toBe(4);
    expect(model.stats().usedBytes).toBe(usedAfterTwoPings);

    // Different custom types with identical payloads must never fold together.
    model.appendEntry("customA", "same");
    model.appendEntry("customB", "same");

    // Non-consecutive duplicates must not fold.
    model.appendEntry("log", "ping");

    // Group markers must never fold even when consecutive and identical.
    model.appendEntry("group", "G");
    model.appendEntry("group", "G");
    model.appendEntry("groupCollapsed", "C");
    model.appendEntry("groupCollapsed", "C");
    model.appendEntry("groupEnd", undefined);
    model.appendEntry("groupEnd", undefined);

    await waitFor(() => {
      expect(model.rowCount()).toBe(10);
    });

    expect(model.stats().retainedEntries).toBe(13);
    expect(model.readRow(0)).toMatchObject({
      data: "ping",
      id: 0,
      repeatCount: 4,
    });
    expect(model.readRow(1)).toMatchObject({
      data: "same",
      id: 1,
      repeatCount: 1,
      type: "customA",
    });
    expect(model.readRow(2)).toMatchObject({
      data: "same",
      id: 2,
      repeatCount: 1,
      type: "customB",
    });
    expect(model.readRow(3)).toMatchObject({
      data: "ping",
      id: 3,
      repeatCount: 1,
      type: "log",
    });
    expect(model.readRow(4)).toMatchObject({
      data: "G",
      repeatCount: 1,
      type: "group",
    });
    expect(model.readRow(5)).toMatchObject({
      data: "G",
      repeatCount: 1,
      type: "group",
    });
    expect(model.readRow(6)).toMatchObject({
      data: "C",
      repeatCount: 1,
      type: "groupCollapsed",
    });
    expect(model.readRow(7)).toMatchObject({
      data: "C",
      repeatCount: 1,
      type: "groupCollapsed",
    });
    expect(model.readRow(8)).toMatchObject({
      data: undefined,
      repeatCount: 1,
      type: "groupEnd",
    });
    expect(model.readRow(9)).toMatchObject({
      data: undefined,
      repeatCount: 1,
      type: "groupEnd",
    });

    model.dispose();
  });

  it("allocates dedicated oversized pages without corrupting adjacent rows and folds oversized duplicates", async () => {
    const pageSizeBytes = 1024;
    const model = createOutputModel({ pageSizeBytes });
    const huge = "x".repeat(pageSizeBytes + 500);

    model.appendEntry("log", "before");
    model.appendEntry("log", huge);
    model.appendEntry("log", huge);
    model.appendEntry("log", "after");

    await waitFor(() => {
      expect(model.rowCount()).toBe(3);
    });

    expect(model.readRow(0)).toMatchObject({
      data: "before",
      id: 0,
      repeatCount: 1,
    });
    expect(model.readRow(1)).toMatchObject({
      data: huge,
      id: 1,
      repeatCount: 2,
    });
    expect(model.readRow(2)).toMatchObject({
      data: "after",
      id: 2,
      repeatCount: 1,
    });
    expect(model.stats().retainedEntries).toBe(4);
    model.dispose();
  });

  it("compresses cold pages leaving the hot LRU, returns loading sentinel, deduplicates decompression, and avoids recompression", async () => {
    const originalCompressionStream = globalThis.CompressionStream;
    const originalDecompressionStream = globalThis.DecompressionStream;
    let compressCalls = 0;
    let decompressCalls = 0;

    function CountingCompressionStream(format: CompressionFormat) {
      compressCalls += 1;
      return new originalCompressionStream(format);
    }
    function CountingDecompressionStream(format: CompressionFormat) {
      decompressCalls += 1;
      return new originalDecompressionStream(format);
    }

    globalThis.CompressionStream =
      CountingCompressionStream as unknown as typeof CompressionStream;
    globalThis.DecompressionStream =
      CountingDecompressionStream as unknown as typeof DecompressionStream;

    try {
      const pageSizeBytes = 1024;
      const model = createOutputModel({
        hotPageCacheCapacity: 2,
        pageSizeBytes,
      });

      const payloads: string[] = [];
      for (let page = 0; page < 4; page += 1) {
        const text = `P${page}-`
          .repeat(Math.ceil(pageSizeBytes / 3))
          .slice(0, pageSizeBytes);
        payloads.push(text);
        model.appendEntry("log", text);
      }

      await waitFor(() => {
        expect(model.rowCount()).toBe(4);
      });

      // Pages 0 and 1 leave the 2-page hot cache and compress asynchronously.
      await waitFor(() => {
        expect(compressCalls).toBe(2);
        expect(model.stats().usedBytes).toBeLessThan(pageSizeBytes * 3);
      });

      const initialReadyVersion = model.pageReadyVersion();
      // Concurrent cold reads must share one decompression job.
      const readFirst = model.readRow(0);
      const readSecond = model.readRow(0);
      expect(readFirst).toEqual({ id: 0, status: "loading" });
      expect(readSecond).toEqual({ id: 0, status: "loading" });
      expect(decompressCalls).toBe(1);

      await waitFor(() => {
        expect(model.pageReadyVersion()).toBeGreaterThan(initialReadyVersion);
      });

      expect(model.readRow(0)).toEqual({
        data: payloads[0],
        id: 0,
        repeatCount: 1,
        status: "ready",
        timestamp: expect.any(Number),
        type: "log",
      });

      // Reading cold page 1 demotes page 3, leaving pages 2 and 3 to compress.
      expect(model.readRow(1)).toEqual({ id: 1, status: "loading" });
      await waitFor(() => {
        expect(model.readRow(1)?.status).toBe("ready");
      });
      expect(model.readRow(1)).toMatchObject({ data: payloads[1], id: 1 });

      // Wait until only hot pages 0 and 1 retain uncompressed buffers.
      await waitFor(() => {
        expect(compressCalls).toBe(4);
        expect(model.stats().usedBytes).toBeLessThan(pageSizeBytes * 2.5);
      });

      // Reading entries() across cold pages must not thrash decompression.
      const decompressCallsBeforeEntries = decompressCalls;
      const snapshot = model.entries();
      expect(snapshot).toHaveLength(4);
      expect(decompressCalls).toBe(decompressCallsBeforeEntries);

      // Cycling already-compressed pages must skip recompression.
      expect(model.readRow(2)).toEqual({ id: 2, status: "loading" });
      await waitFor(() => {
        expect(model.readRow(2)?.status).toBe("ready");
      });
      expect(model.readRow(2)).toMatchObject({ data: payloads[2], id: 2 });

      expect(model.readRow(3)).toEqual({ id: 3, status: "loading" });
      await waitFor(() => {
        expect(model.readRow(3)?.status).toBe("ready");
      });
      expect(model.readRow(3)).toMatchObject({ data: payloads[3], id: 3 });

      expect(model.readRow(0)).toEqual({ id: 0, status: "loading" });
      await waitFor(() => {
        expect(model.readRow(0)?.status).toBe("ready");
      });
      expect(model.readRow(0)).toMatchObject({ data: payloads[0], id: 0 });
      expect(compressCalls).toBe(4);

      model.dispose();
    } finally {
      globalThis.CompressionStream = originalCompressionStream;
      globalThis.DecompressionStream = originalDecompressionStream;
    }
  });

  it("keeps pages uncompressed transparently when CompressionStream is unavailable", async () => {
    const originalCompressionStream = globalThis.CompressionStream;
    const originalDecompressionStream = globalThis.DecompressionStream;
    // @ts-expect-error Simulate runtime without CompressionStream support.
    globalThis.CompressionStream = undefined;
    // @ts-expect-error Simulate runtime without DecompressionStream support.
    globalThis.DecompressionStream = undefined;

    try {
      const pageSizeBytes = 256;
      const model = createOutputModel({
        hotPageCacheCapacity: 1,
        pageSizeBytes,
      });

      const values = ["a", "b", "c"].map((char) => char.repeat(pageSizeBytes));
      for (const value of values) {
        model.appendEntry("log", value);
      }

      await waitFor(() => {
        expect(model.rowCount()).toBe(3);
      });

      expect(model.readRow(0)).toMatchObject({
        data: values[0],
        id: 0,
        status: "ready",
      });
      expect(model.readRow(1)).toMatchObject({
        data: values[1],
        id: 1,
        status: "ready",
      });
      expect(model.readRow(2)).toMatchObject({
        data: values[2],
        id: 2,
        status: "ready",
      });
      model.dispose();
    } finally {
      globalThis.CompressionStream = originalCompressionStream;
      globalThis.DecompressionStream = originalDecompressionStream;
    }
  });

  it("ignores stale compression and decompression completions after clearEntries", async () => {
    const pageSizeBytes = 512;
    const model = createOutputModel({
      hotPageCacheCapacity: 1,
      pageSizeBytes,
    });

    for (let i = 0; i < 4; i += 1) {
      model.appendEntry("log", String(i).repeat(pageSizeBytes));
    }
    await waitFor(() => {
      expect(model.rowCount()).toBe(4);
    });

    // Clear while cold-page compression may still be in flight.
    model.clearEntries();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(model.rowCount()).toBe(0);
    expect(model.stats().usedBytes).toBe(0);
    expect(model.stats().retainedEntries).toBe(0);
    expect(model.stats().evictedEntries).toBe(0);
    model.dispose();
  });

  it("ring-evicts oldest pages in O(1), accounts for folded repeatCount, and supports dynamic budget shrinking", async () => {
    const pageSizeBytes = 256;
    const model = createOutputModel({
      hotPageCacheCapacity: 8,
      maxMemoryBytes: 1024,
      pageSizeBytes,
    });

    for (let i = 0; i < 10; i += 1) {
      const payload = `${i}-`.repeat(128).slice(0, pageSizeBytes);
      model.appendEntry("log", payload);
      model.appendEntry("log", payload);
      model.appendEntry("log", payload);
    }

    await waitFor(() => {
      expect(model.stats().evictedEntries).toBeGreaterThan(0);
    });

    const statsAfterAppend = model.stats();
    expect(statsAfterAppend.usedBytes).toBeLessThanOrEqual(1024);
    expect(
      statsAfterAppend.retainedEntries + statsAfterAppend.evictedEntries
    ).toBe(30);
    // Surviving row IDs stay strictly monotonic across evicted pages.
    const firstSurvivingId = model.getRowId(0);
    expect(firstSurvivingId).toBeGreaterThan(0);
    expect(model.getRowId(model.rowCount() - 1)).toBe(9);
    expect(model.readRow(model.rowCount() - 1)).toMatchObject({
      id: 9,
      repeatCount: 3,
    });

    model.setMaxMemoryBytes(0);
    model.setMaxMemoryBytes(-100);
    model.setMaxMemoryBytes(Number.NaN);
    flush();
    expect(model.stats().maxMemoryBytes).toBe(1024);

    model.setMaxMemoryBytes(512);
    flush();
    expect(model.stats().maxMemoryBytes).toBe(512);
    expect(model.stats().usedBytes).toBeLessThanOrEqual(512);
    expect(model.stats().retainedEntries + model.stats().evictedEntries).toBe(
      30
    );

    // Budget below one page must evict all rows without looping forever.
    model.setMaxMemoryBytes(16);
    flush();
    expect(model.rowCount()).toBe(0);
    expect(model.stats()).toEqual({
      evictedEntries: 30,
      maxMemoryBytes: 16,
      retainedEntries: 0,
      usedBytes: 0,
    });

    model.dispose();
  });

  it("compacts metadata arrays when evicted prefix exceeds 50% of capacity", async () => {
    const pageSizeBytes = 256;
    const model = createOutputModel({
      hotPageCacheCapacity: 8,
      maxMemoryBytes: 64 * 1024,
      pageSizeBytes,
    });

    // Emit more than 256 distinct small rows so capacity grows and dead prefix exceeds 50%.
    for (let i = 0; i < 400; i += 1) {
      model.appendEntry("log", `row-${String(i).padStart(4, "0")}`);
    }
    await waitFor(() => {
      expect(model.stats().retainedEntries).toBe(400);
    });

    // Tighten budget so oldest pages evict past half of the 512-slot metadata buffer.
    model.setMaxMemoryBytes(4096);
    flush();

    expect(model.stats().evictedEntries).toBeGreaterThan(260);
    expect(model.rowCount()).toBe(model.stats().retainedEntries);
    expect(model.stats().retainedEntries + model.stats().evictedEntries).toBe(
      400
    );
    const lastIndex = model.rowCount() - 1;
    expect(model.getRowId(lastIndex)).toBe(399);
    expect(model.readRow(lastIndex)).toMatchObject({
      data: "row-0399",
      id: 399,
      repeatCount: 1,
      status: "ready",
    });

    model.dispose();
  });

  it("falls back without throwing when deflate-raw stream construction fails", async () => {
    const originalCompressionStream = globalThis.CompressionStream;
    function UnsupportedCompressionStream() {
      throw new TypeError("deflate-raw unsupported");
    }
    globalThis.CompressionStream =
      UnsupportedCompressionStream as unknown as typeof CompressionStream;

    try {
      const pageSizeBytes = 128;
      const model = createOutputModel({
        hotPageCacheCapacity: 1,
        pageSizeBytes,
      });

      model.appendEntry("log", "a".repeat(pageSizeBytes));
      model.appendEntry("log", "b".repeat(pageSizeBytes));
      model.appendEntry("log", "c".repeat(pageSizeBytes));

      await waitFor(() => {
        expect(model.rowCount()).toBe(3);
      });

      expect(model.readRow(0)).toMatchObject({
        data: "a".repeat(pageSizeBytes),
        status: "ready",
      });
      model.dispose();
    } finally {
      globalThis.CompressionStream = originalCompressionStream;
    }
  });

  it("cancels pending animation frame on dispose without flushing", () => {
    vi.useFakeTimers();
    const cancelSpy = vi.spyOn(globalThis, "cancelAnimationFrame");

    try {
      const model = createOutputModel();
      model.appendEntry("log", "pending");
      expect(model.rowCount()).toBe(0);

      model.dispose();
      expect(cancelSpy).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(50);
      flush();
      expect(model.rowCount()).toBe(0);

      model.dispose();
      expect(cancelSpy).toHaveBeenCalledTimes(1);
    } finally {
      cancelSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("keeps lazy entries() references stable for unchanged rows and resets cleanly on clearEntries", async () => {
    const model = createOutputModel();
    expect(model.getGeneration()).toBe(0);
    model.appendEntry("log", "first");
    await waitFor(() => {
      expect(model.entries()).toHaveLength(1);
    });
    const [firstEntryRef] = model.entries();

    model.appendEntry("log", "second");
    await waitFor(() => {
      expect(model.entries()).toHaveLength(2);
    });
    expect(model.entries()[0]).toBe(firstEntryRef);

    model.clearEntries();
    flush();
    expect(model.getGeneration()).toBe(1);
    expect(model.entries()).toEqual([]);
    expect(model.rowCount()).toBe(0);
    expect(model.stats().usedBytes).toBe(0);

    model.appendEntry("log", "after-clear");
    await waitFor(() => {
      expect(model.entries()[0]).toMatchObject({
        data: "after-clear",
        id: 0,
      });
    });

    model.dispose();
    expect(model.getGeneration()).toBe(2);
  });
});
