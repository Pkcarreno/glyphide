import { DEFAULT_MAX_OUTPUT_MEMORY_BYTES } from "@glyphide/rpc-protocol/constants";
import {
  decodeOutputPayload,
  OutputEncoding,
  OutputTypeCode,
  readOutputBatchRecords,
  resolveOutputTypeCode,
  resolveOutputTypeName,
} from "@glyphide/rpc-protocol/output-batch";
import type { EngineOutputBatchPayload } from "@glyphide/rpc-protocol/types";
import type { Accessor } from "solid-js";
import { createSignal } from "solid-js";
import { startPerfSpan } from "../../helpers/perf-marks.ts";

/**
 * Fixed payload page capacity in bytes (256 KB).
 *
 * @public
 */
export const OUTPUT_PAGE_SIZE_BYTES = 256 * 1024;

/**
 * Default number of sealed pages kept uncompressed in the hot least-recently-used (LRU) cache (~2 MB).
 *
 * @public
 */
export const DEFAULT_HOT_PAGE_CACHE_CAPACITY = 8;

const INITIAL_METADATA_CAPACITY = 256;
const CUSTOM_TYPE_LENGTH_BYTE_LENGTH = 2;
const MAX_UINT16 = 0xff_ff;
const MAX_UINT32 = 0xff_ff_ff_ff;
const ARENA_ENCODING_UNDEFINED = 3;

const METADATA_BYTES_PER_SLOT =
  Uint32Array.BYTES_PER_ELEMENT + // pageIds
  Uint32Array.BYTES_PER_ELEMENT + // byteOffsets
  Uint32Array.BYTES_PER_ELEMENT + // byteLengths
  Uint8Array.BYTES_PER_ELEMENT + // typeCodes
  Uint8Array.BYTES_PER_ELEMENT + // encodings
  Float64Array.BYTES_PER_ELEMENT + // timestamps
  Uint32Array.BYTES_PER_ELEMENT + // repeatCounts
  Float64Array.BYTES_PER_ELEMENT; // rowIds

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

/**
 * A single output row emitted by the execution engine.
 * The `data` field is engine-defined; views decide how to render it.
 *
 * Despite its name, this type models an Output Row (see GLOSSARY.md): one row
 * can fold `repeatCount` Output Entries.
 */
export interface OutputEntry {
  /** Engine-defined payload. */
  data: unknown;
  /** Monotonic identifier for keyed rendering across evictions. */
  id: number;
  /** Number of consecutive identical records folded into this row. */
  repeatCount?: number;
  /** Millisecond timestamp of when the entry was received. */
  timestamp: number;
  /** Output category (e.g. "log", "warn", "error", "system"). */
  type: string;
}

/**
 * Byte-budget and retention metrics for the output arena.
 *
 * @public
 */
export interface OutputStats {
  /** Output Entries dropped by oldest-page ring eviction (counting folded repeats). */
  evictedEntries: number;
  /** Active byte budget enforced across hot pages, compressed pages, and active metadata. */
  maxMemoryBytes: number;
  /** Output Entries currently retained in the arena (counting folded repeats). */
  retainedEntries: number;
  /** Current bytes used by hot pages, compressed pages, and active metadata. */
  usedBytes: number;
}

/**
 * Placeholder returned synchronously when a row resides in a compressed cold page.
 *
 * @public
 */
export interface OutputRowLoading {
  /** Stable monotonic identifier of the requested row. */
  id: number;
  /** Discriminant indicating async decompression is in progress. */
  status: "loading";
}

/**
 * Fully decoded output row read synchronously from a hot arena page.
 *
 * @public
 */
export interface OutputRowReady extends OutputEntry {
  /** Number of consecutive identical records folded into this row. */
  repeatCount: number;
  /** Discriminant indicating the row payload is decoded and ready. */
  status: "ready";
}

/**
 * Synchronous result returned by `OutputModel.readRow`.
 *
 * @public
 */
export type OutputRowResult = OutputRowLoading | OutputRowReady;

/**
 * Optional configuration for constructing an `OutputModel`.
 *
 * @public
 */
export interface OutputModelOptions {
  /** Maximum sealed pages kept uncompressed in the hot LRU cache. */
  hotPageCacheCapacity?: number;
  /** Initial byte budget enforced for retained output memory. */
  maxMemoryBytes?: number;
  /** Fixed byte size for standard payload pages. */
  pageSizeBytes?: number;
}

/**
 * Paged binary arena model for execution output logs.
 * Supports transferable batch ingestion, duplicate folding, cold-page compression,
 * and O(1) oldest-page ring eviction.
 */
export interface OutputModel {
  /** Ingests an `ENGINE.OUTPUT_BATCH` frame into the arena. */
  appendBatch: (batch: EngineOutputBatchPayload) => void;
  /** Encodes and appends a single host, system, or mock entry into the arena. */
  appendEntry: (type: string, data: unknown) => void;
  /** Removes all retained pages, cancels pending flushes, and resets metrics. */
  clearEntries: () => void;
  /** Cancels pending animation frames and releases arena buffers. */
  dispose: () => void;
  /** Lazy compatibility accessor returning materialized `OutputEntry` items. */
  entries: Accessor<readonly OutputEntry[]>;
  /** Returns the current arena generation, incremented on clear and dispose. */
  getGeneration: () => number;
  /** Returns the stable monotonic row ID at `index`, or `-1` when out of bounds. */
  getRowId: (index: number) => number;
  /** Returns the repeat count at `index`, or `0` when out of bounds. */
  getRowRepeatCount: (index: number) => number;
  /** Returns the numeric `OutputTypeCode` at `index`, or `-1` when out of bounds. */
  getRowTypeCode: (index: number) => number;
  /** Reactive counter incremented when a cold compressed page finishes decompressing. */
  pageReadyVersion: Accessor<number>;
  /** Reads a single row synchronously, returning a loading sentinel for cold pages. */
  readRow: (index: number) => OutputRowResult | undefined;
  /** Reactive accessor for the number of retained distinct rows. */
  rowCount: Accessor<number>;
  /** Updates the active byte budget and evicts oldest pages synchronously if over limit. */
  setMaxMemoryBytes: (bytes: number) => void;
  /** Reactive accessor for byte-budget and retention metrics. */
  stats: Accessor<OutputStats>;
  /** Reactive counter incremented when pending arena writes flush to subscribers. */
  version: Accessor<number>;
}

interface ArenaPage {
  bytes: Uint8Array<ArrayBuffer> | null;
  compressedBytes: Uint8Array<ArrayBuffer> | null;
  compressionPromise: Promise<void> | null;
  decompressionPromise: Promise<void> | null;
  entryCount: number;
  hasCompressionFailed: boolean;
  hasDecompressionFailed: boolean;
  isDisposed: boolean;
  isSealed: boolean;
  readonly pageId: number;
  rowCount: number;
  usedPayloadBytes: number;
}

interface EncodedRecordPayload {
  encoding: number;
  payloadBytes: Uint8Array<ArrayBuffer>;
}

function isGroupTypeCode(typeCode: number): boolean {
  return (
    typeCode === OutputTypeCode.Group ||
    typeCode === OutputTypeCode.GroupCollapsed ||
    typeCode === OutputTypeCode.GroupEnd
  );
}

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function normalizePositiveInteger(
  value: number | undefined,
  fallback: number
): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    return fallback;
  }
  return value;
}

function normalizeBudgetBytes(
  value: number | undefined,
  fallback: number
): number {
  if (!isPositiveFiniteNumber(value)) {
    return fallback;
  }
  const floored = Math.floor(value);
  return floored >= 1 ? floored : fallback;
}

function getNextPowerOfTwo(value: number): number {
  let result = INITIAL_METADATA_CAPACITY;
  while (result < value) {
    result *= 2;
  }
  return result;
}

function isCompressionSupported(): boolean {
  return (
    typeof globalThis.CompressionStream === "function" &&
    typeof globalThis.DecompressionStream === "function"
  );
}

function encodeCustomTypeBytes(type: string): Uint8Array<ArrayBuffer> {
  const encoded = utf8Encoder.encode(type);
  if (encoded.byteLength <= MAX_UINT16) {
    return encoded;
  }
  // Cut at a valid UTF-8 codepoint boundary so strict TextDecoder accepts the stored type.
  let end = MAX_UINT16;
  while (end > 0 && encoded[end] >= 0x80 && encoded[end] <= 0xbf) {
    end -= 1;
  }
  return encoded.slice(0, end);
}

function buildStoredBytes(
  typeCode: number,
  type: string,
  payloadBytes: Uint8Array<ArrayBuffer>
): Uint8Array<ArrayBuffer> {
  if (typeCode !== OutputTypeCode.Custom) {
    return payloadBytes;
  }
  const customTypeBytes = encodeCustomTypeBytes(type);
  const combined = new Uint8Array(
    CUSTOM_TYPE_LENGTH_BYTE_LENGTH +
      customTypeBytes.byteLength +
      payloadBytes.byteLength
  );
  const view = new DataView(combined.buffer);
  view.setUint16(0, customTypeBytes.byteLength, true);
  combined.set(customTypeBytes, CUSTOM_TYPE_LENGTH_BYTE_LENGTH);
  combined.set(
    payloadBytes,
    CUSTOM_TYPE_LENGTH_BYTE_LENGTH + customTypeBytes.byteLength
  );
  return combined;
}

function encodeEntryPayload(data: unknown): EncodedRecordPayload {
  if (typeof data === "string") {
    return {
      encoding: OutputEncoding.PlainUtf8Text,
      payloadBytes: utf8Encoder.encode(data),
    };
  }
  if (data === undefined) {
    return {
      encoding: ARENA_ENCODING_UNDEFINED,
      payloadBytes: new Uint8Array(0),
    };
  }
  if (typeof data === "number" && !Number.isFinite(data)) {
    return {
      encoding: OutputEncoding.PlainUtf8Text,
      payloadBytes: utf8Encoder.encode(String(data)),
    };
  }
  try {
    const json: string | undefined = JSON.stringify(data);
    if (json !== undefined) {
      return {
        encoding: OutputEncoding.RawQuickJsJsonTokens,
        payloadBytes: utf8Encoder.encode(json),
      };
    }
  } catch {
    // Fall back to plain text when JSON serialization fails (circular references, BigInt).
  }
  return {
    encoding: OutputEncoding.PlainUtf8Text,
    payloadBytes: utf8Encoder.encode(String(data)),
  };
}

function decodeArenaRow(
  typeCode: number,
  encoding: number,
  bytes: Uint8Array<ArrayBuffer>
): { data: unknown; type: string } {
  let type: string;
  let payloadBytes: Uint8Array<ArrayBuffer>;

  if (typeCode === OutputTypeCode.Custom) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const customLength = view.getUint16(0, true);
    const payloadStart = CUSTOM_TYPE_LENGTH_BYTE_LENGTH + customLength;
    type = utf8Decoder.decode(
      bytes.subarray(CUSTOM_TYPE_LENGTH_BYTE_LENGTH, payloadStart)
    );
    payloadBytes = bytes.subarray(payloadStart);
  } else {
    type = resolveOutputTypeName(typeCode) ?? "log";
    payloadBytes = bytes;
  }

  const data =
    encoding === ARENA_ENCODING_UNDEFINED
      ? undefined
      : decodeOutputPayload(encoding as OutputEncoding, payloadBytes);

  return { data, type };
}

function areBytesEqual(
  first: Uint8Array,
  firstOffset: number,
  second: Uint8Array,
  secondOffset: number,
  byteLength: number
): boolean {
  for (let index = 0; index < byteLength; index += 1) {
    if (first[firstOffset + index] !== second[secondOffset + index]) {
      return false;
    }
  }
  return true;
}

async function readStreamChunks(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  chunks: Uint8Array[],
  totalBytes: number
): Promise<number> {
  const { done, value } = await reader.read();
  if (done) {
    return totalBytes;
  }
  chunks.push(value);
  return readStreamChunks(reader, chunks, totalBytes + value.byteLength);
}

async function transformWithWebStream(
  input: Uint8Array<ArrayBuffer>,
  transform: CompressionStream | DecompressionStream
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = transform.writable.getWriter();
  const reader = transform.readable.getReader();

  // Read and write concurrently to avoid backpressure deadlocks on large pages.
  const readPromise = (async (): Promise<Uint8Array<ArrayBuffer>> => {
    const chunks: Uint8Array[] = [];
    const totalBytes = await readStreamChunks(reader, chunks, 0);

    if (chunks.length === 1) {
      const [onlyChunk] = chunks;
      if (
        onlyChunk.buffer instanceof ArrayBuffer &&
        onlyChunk.byteOffset === 0 &&
        onlyChunk.byteLength === onlyChunk.buffer.byteLength
      ) {
        return onlyChunk as Uint8Array<ArrayBuffer>;
      }
    }

    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  })();

  const writePromise = (async (): Promise<void> => {
    await writer.write(input);
    await writer.close();
  })();

  const [, output] = await Promise.all([writePromise, readPromise]);
  return output;
}

async function compressDeflateRaw(
  input: Uint8Array<ArrayBuffer>
): Promise<Uint8Array<ArrayBuffer>> {
  return await transformWithWebStream(
    input,
    new CompressionStream("deflate-raw")
  );
}

async function decompressDeflateRaw(
  input: Uint8Array<ArrayBuffer>
): Promise<Uint8Array<ArrayBuffer>> {
  return await transformWithWebStream(
    input,
    new DecompressionStream("deflate-raw")
  );
}

interface PageQueue {
  clear: () => void;
  dequeue: () => ArenaPage | undefined;
  enqueue: (page: ArenaPage) => void;
  readonly length: number;
}

function createPageQueue(): PageQueue {
  let head = 0;
  let items: Array<ArenaPage | undefined> = [];

  return {
    clear(): void {
      head = 0;
      items = [];
    },
    dequeue(): ArenaPage | undefined {
      if (head >= items.length) {
        return undefined;
      }
      const page = items[head];
      items[head] = undefined;
      head += 1;

      if (head === items.length) {
        head = 0;
        items = [];
      } else if (head > items.length / 2) {
        items = items.slice(head);
        head = 0;
      }
      return page;
    },
    enqueue(page: ArenaPage): void {
      items.push(page);
    },
    get length(): number {
      return items.length - head;
    },
  };
}

interface RowMetadataIndex {
  readonly activeBytes: number;
  advanceHead: (count: number) => void;
  append: (
    pageId: number,
    byteOffset: number,
    byteLength: number,
    typeCode: number,
    encoding: number,
    timestamp: number,
    rowId: number
  ) => void;
  byteLengths: Uint32Array;
  byteOffsets: Uint32Array;
  capacity: number;
  encodings: Uint8Array;
  headRowIndex: number;
  pageIds: Uint32Array;
  repeatCounts: Uint32Array;
  reset: () => void;
  resolveSlot: (rowIndex: number) => number;
  readonly retainedRowCount: number;
  rowIds: Float64Array;
  tailRowIndex: number;
  timestamps: Float64Array;
  typeCodes: Uint8Array;
}

function createRowMetadataIndex(): RowMetadataIndex {
  const index: RowMetadataIndex = {
    get activeBytes(): number {
      return (
        (index.tailRowIndex - index.headRowIndex) * METADATA_BYTES_PER_SLOT
      );
    },
    advanceHead(count: number): void {
      index.headRowIndex += count;
      if (index.headRowIndex >= index.tailRowIndex) {
        index.headRowIndex = 0;
        index.tailRowIndex = 0;
        if (index.capacity > INITIAL_METADATA_CAPACITY) {
          index.reset();
        }
        return;
      }

      const retained = index.tailRowIndex - index.headRowIndex;
      if (index.headRowIndex > index.capacity / 2) {
        if (
          retained <= index.capacity / 4 &&
          index.capacity > INITIAL_METADATA_CAPACITY
        ) {
          resizeTo(
            Math.max(INITIAL_METADATA_CAPACITY, getNextPowerOfTwo(retained * 2))
          );
        } else {
          compactInPlace();
        }
      }
    },
    append(
      pageId: number,
      byteOffset: number,
      byteLength: number,
      typeCode: number,
      encoding: number,
      timestamp: number,
      rowId: number
    ): void {
      ensureSlot();
      const slot = index.tailRowIndex;
      index.pageIds[slot] = pageId;
      index.byteOffsets[slot] = byteOffset;
      index.byteLengths[slot] = byteLength;
      index.typeCodes[slot] = typeCode;
      index.encodings[slot] = encoding;
      index.timestamps[slot] = timestamp;
      index.repeatCounts[slot] = 1;
      index.rowIds[slot] = rowId;
      index.tailRowIndex += 1;
    },
    byteLengths: new Uint32Array(0),
    byteOffsets: new Uint32Array(0),
    capacity: 0,
    encodings: new Uint8Array(0),
    headRowIndex: 0,
    pageIds: new Uint32Array(0),
    repeatCounts: new Uint32Array(0),
    reset(): void {
      index.byteLengths = new Uint32Array(0);
      index.byteOffsets = new Uint32Array(0);
      index.capacity = 0;
      index.encodings = new Uint8Array(0);
      index.headRowIndex = 0;
      index.pageIds = new Uint32Array(0);
      index.repeatCounts = new Uint32Array(0);
      index.rowIds = new Float64Array(0);
      index.tailRowIndex = 0;
      index.timestamps = new Float64Array(0);
      index.typeCodes = new Uint8Array(0);
    },
    resolveSlot(rowIndex: number): number {
      if (rowIndex < 0 || rowIndex >= index.tailRowIndex - index.headRowIndex) {
        return -1;
      }
      return index.headRowIndex + rowIndex;
    },
    get retainedRowCount(): number {
      return index.tailRowIndex - index.headRowIndex;
    },
    rowIds: new Float64Array(0),
    tailRowIndex: 0,
    timestamps: new Float64Array(0),
    typeCodes: new Uint8Array(0),
  };

  function compactInPlace(): void {
    const start = index.headRowIndex;
    const end = index.tailRowIndex;
    index.pageIds.copyWithin(0, start, end);
    index.byteOffsets.copyWithin(0, start, end);
    index.byteLengths.copyWithin(0, start, end);
    index.typeCodes.copyWithin(0, start, end);
    index.encodings.copyWithin(0, start, end);
    index.timestamps.copyWithin(0, start, end);
    index.repeatCounts.copyWithin(0, start, end);
    index.rowIds.copyWithin(0, start, end);
    index.headRowIndex = 0;
    index.tailRowIndex = end - start;
  }

  function resizeTo(nextCapacity: number): void {
    const start = index.headRowIndex;
    const end = index.tailRowIndex;
    const retained = end - start;

    const nextPageIds = new Uint32Array(nextCapacity);
    const nextByteOffsets = new Uint32Array(nextCapacity);
    const nextByteLengths = new Uint32Array(nextCapacity);
    const nextTypeCodes = new Uint8Array(nextCapacity);
    const nextEncodings = new Uint8Array(nextCapacity);
    const nextTimestamps = new Float64Array(nextCapacity);
    const nextRepeatCounts = new Uint32Array(nextCapacity);
    const nextRowIds = new Float64Array(nextCapacity);

    if (retained > 0) {
      nextPageIds.set(index.pageIds.subarray(start, end));
      nextByteOffsets.set(index.byteOffsets.subarray(start, end));
      nextByteLengths.set(index.byteLengths.subarray(start, end));
      nextTypeCodes.set(index.typeCodes.subarray(start, end));
      nextEncodings.set(index.encodings.subarray(start, end));
      nextTimestamps.set(index.timestamps.subarray(start, end));
      nextRepeatCounts.set(index.repeatCounts.subarray(start, end));
      nextRowIds.set(index.rowIds.subarray(start, end));
    }

    index.pageIds = nextPageIds;
    index.byteOffsets = nextByteOffsets;
    index.byteLengths = nextByteLengths;
    index.typeCodes = nextTypeCodes;
    index.encodings = nextEncodings;
    index.timestamps = nextTimestamps;
    index.repeatCounts = nextRepeatCounts;
    index.rowIds = nextRowIds;
    index.capacity = nextCapacity;
    index.headRowIndex = 0;
    index.tailRowIndex = retained;
  }

  function ensureSlot(): void {
    if (index.tailRowIndex < index.capacity) {
      return;
    }
    if (index.capacity === 0) {
      resizeTo(INITIAL_METADATA_CAPACITY);
      return;
    }
    if (index.headRowIndex > index.capacity / 2) {
      compactInPlace();
      return;
    }
    resizeTo(index.capacity * 2);
  }

  return index;
}

/** Creates a new paged binary arena `OutputModel`. */
export function createOutputModel(
  options: OutputModelOptions = {}
): OutputModel {
  const pageSizeBytes = normalizePositiveInteger(
    options.pageSizeBytes,
    OUTPUT_PAGE_SIZE_BYTES
  );
  const hotPageCacheCapacity = normalizePositiveInteger(
    options.hotPageCacheCapacity,
    DEFAULT_HOT_PAGE_CACHE_CAPACITY
  );
  let maxMemoryBytes = normalizeBudgetBytes(
    options.maxMemoryBytes,
    DEFAULT_MAX_OUTPUT_MEMORY_BYTES
  );

  const metadata = createRowMetadataIndex();
  const pageQueue = createPageQueue();
  const pagesById = new Map<number, ArenaPage>();
  const hotLru = new Map<number, ArenaPage>();

  let activeTailPage: ArenaPage | null = null;
  let arenaGeneration = 0;
  let compressedPagesBytes = 0;
  let evictedEntries = 0;
  let hotPagesBytes = 0;
  let hasPendingUpdates = false;
  let isModelDisposed = false;
  let nextPageId = 0;
  let nextRowId = 0;
  let rafId: number | null = null;
  let retainedEntries = 0;

  let cachedEntries: readonly OutputEntry[] | null = null;
  let cachedEntryById = new Map<number, OutputEntry>();
  let lastMaterializedPageReady = -1;
  let lastMaterializedVersion = -1;

  const [rowCount, setRowCount] = createSignal<number>(0);
  const [version, setVersion] = createSignal<number>(0);
  const [pageReadyVersion, setPageReadyVersion] = createSignal<number>(0);
  const [stats, setStats] = createSignal<OutputStats>({
    evictedEntries: 0,
    maxMemoryBytes,
    retainedEntries: 0,
    usedBytes: 0,
  });

  function getUsedBytes(): number {
    return hotPagesBytes + compressedPagesBytes + metadata.activeBytes;
  }

  function buildStatsSnapshot(): OutputStats {
    return {
      evictedEntries,
      maxMemoryBytes,
      retainedEntries,
      usedBytes: getUsedBytes(),
    };
  }

  function cancelPendingFlush(): void {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function isPageStale(page: ArenaPage, generation: number): boolean {
    return page.isDisposed || isModelDisposed || generation !== arenaGeneration;
  }

  function flush(): void {
    rafId = null;
    if (isModelDisposed || !hasPendingUpdates) {
      return;
    }

    const endFlush = startPerfSpan("glyphide:output:flush");
    try {
      hasPendingUpdates = false;
      setRowCount(metadata.retainedRowCount);
      setVersion((prev) => prev + 1);
      setStats(buildStatsSnapshot());
    } finally {
      endFlush();
    }
  }

  function scheduleFlush(): void {
    hasPendingUpdates = true;
    if (rafId === null) {
      rafId = requestAnimationFrame(flush);
    }
  }

  function startCompression(page: ArenaPage): void {
    if (
      page.isDisposed ||
      page.bytes === null ||
      page.compressedBytes !== null ||
      page.compressionPromise !== null ||
      page.hasCompressionFailed ||
      !isCompressionSupported()
    ) {
      return;
    }

    const generation = arenaGeneration;
    const snapshot = page.bytes.subarray(0, page.usedPayloadBytes);
    const promise = compressDeflateRaw(snapshot)
      .then((compressed) => {
        page.compressionPromise = null;
        if (isPageStale(page, generation)) {
          return;
        }
        page.compressedBytes = compressed;
        compressedPagesBytes += compressed.byteLength;
        if (!hotLru.has(page.pageId) && page.bytes !== null) {
          hotPagesBytes -= page.bytes.byteLength;
          page.bytes = null;
        }
        if (rafId === null) {
          setStats(buildStatsSnapshot());
        }
      })
      .catch(() => {
        page.compressionPromise = null;
        page.hasCompressionFailed = true;
      });

    page.compressionPromise = promise;
  }

  function demoteHotPage(page: ArenaPage): void {
    if (page.isDisposed || page.bytes === null) {
      return;
    }
    if (page.compressedBytes !== null) {
      hotPagesBytes -= page.bytes.byteLength;
      page.bytes = null;
      return;
    }
    startCompression(page);
  }

  function touchHotPage(page: ArenaPage): void {
    if (!page.isSealed || page.isDisposed || page.bytes === null) {
      return;
    }
    if (hotLru.has(page.pageId)) {
      hotLru.delete(page.pageId);
      hotLru.set(page.pageId, page);
      return;
    }
    hotLru.set(page.pageId, page);
    while (hotLru.size > hotPageCacheCapacity) {
      const oldestId = hotLru.keys().next().value;
      if (oldestId === undefined) {
        break;
      }
      const oldestPage = hotLru.get(oldestId);
      hotLru.delete(oldestId);
      if (oldestPage) {
        demoteHotPage(oldestPage);
      }
    }
  }

  function decompressColdPage(page: ArenaPage): void {
    if (
      page.isDisposed ||
      page.bytes !== null ||
      page.compressedBytes === null ||
      page.decompressionPromise !== null ||
      page.hasDecompressionFailed ||
      !isCompressionSupported()
    ) {
      return;
    }

    const generation = arenaGeneration;
    const promise = decompressDeflateRaw(page.compressedBytes)
      .then((decompressed) => {
        page.decompressionPromise = null;
        if (isPageStale(page, generation)) {
          return;
        }
        page.bytes = decompressed;
        hotPagesBytes += decompressed.byteLength;
        // Skip budget eviction on read so opening an old page near the limit does not evict itself.
        touchHotPage(page);
        if (rafId === null) {
          setStats(buildStatsSnapshot());
        }
        setPageReadyVersion((prev) => prev + 1);
      })
      .catch(() => {
        page.decompressionPromise = null;
        page.hasDecompressionFailed = true;
      });

    page.decompressionPromise = promise;
  }

  function sealPage(page: ArenaPage): void {
    if (page.isSealed || page.isDisposed) {
      return;
    }
    page.isSealed = true;
    if (activeTailPage === page) {
      activeTailPage = null;
    }
    touchHotPage(page);
  }

  function allocatePage(byteLength: number): ArenaPage {
    const page: ArenaPage = {
      bytes: new Uint8Array(byteLength),
      compressedBytes: null,
      compressionPromise: null,
      decompressionPromise: null,
      entryCount: 0,
      hasCompressionFailed: false,
      hasDecompressionFailed: false,
      isDisposed: false,
      isSealed: false,
      pageId: nextPageId,
      rowCount: 0,
      usedPayloadBytes: 0,
    };
    nextPageId += 1;
    hotPagesBytes += byteLength;
    pageQueue.enqueue(page);
    pagesById.set(page.pageId, page);
    return page;
  }

  function evictOldestPage(): void {
    const oldest = pageQueue.dequeue();
    if (!oldest) {
      return;
    }
    oldest.isDisposed = true;
    hotLru.delete(oldest.pageId);
    pagesById.delete(oldest.pageId);

    if (oldest.bytes !== null) {
      hotPagesBytes -= oldest.bytes.byteLength;
      oldest.bytes = null;
    }
    if (oldest.compressedBytes !== null) {
      compressedPagesBytes -= oldest.compressedBytes.byteLength;
      oldest.compressedBytes = null;
    }
    if (activeTailPage === oldest) {
      activeTailPage = null;
    }

    metadata.advanceHead(oldest.rowCount);
    retainedEntries -= oldest.entryCount;
    evictedEntries += oldest.entryCount;
  }

  function evictToBudget(): void {
    while (getUsedBytes() > maxMemoryBytes && pageQueue.length > 0) {
      evictOldestPage();
    }
  }

  function tryFoldDuplicate(
    typeCode: number,
    encoding: number,
    storedBytes: Uint8Array<ArrayBuffer>
  ): boolean {
    if (isGroupTypeCode(typeCode) || metadata.retainedRowCount === 0) {
      return false;
    }

    const previousSlot = metadata.tailRowIndex - 1;
    if (
      metadata.typeCodes[previousSlot] !== typeCode ||
      metadata.encodings[previousSlot] !== encoding ||
      metadata.byteLengths[previousSlot] !== storedBytes.byteLength ||
      metadata.repeatCounts[previousSlot] >= MAX_UINT32
    ) {
      return false;
    }

    const previousPage = pagesById.get(metadata.pageIds[previousSlot]);
    if (
      !previousPage ||
      previousPage.isDisposed ||
      previousPage.bytes === null
    ) {
      return false;
    }

    if (
      !areBytesEqual(
        previousPage.bytes,
        metadata.byteOffsets[previousSlot],
        storedBytes,
        0,
        storedBytes.byteLength
      )
    ) {
      return false;
    }

    metadata.repeatCounts[previousSlot] += 1;
    previousPage.entryCount += 1;
    retainedEntries += 1;
    return true;
  }

  function ingestRecord(
    typeCode: number,
    encoding: number,
    timestampMs: number,
    storedBytes: Uint8Array<ArrayBuffer>
  ): void {
    if (tryFoldDuplicate(typeCode, encoding, storedBytes)) {
      return;
    }

    const recordLength = storedBytes.byteLength;
    let targetPage: ArenaPage;
    let byteOffset = 0;

    if (recordLength > pageSizeBytes) {
      // Seal any open tail page first so every page spans a contiguous metadata slice.
      if (activeTailPage !== null) {
        sealPage(activeTailPage);
      }
      targetPage = allocatePage(recordLength);
      targetPage.bytes?.set(storedBytes, 0);
      targetPage.usedPayloadBytes = recordLength;
      targetPage.rowCount = 1;
      targetPage.entryCount = 1;
      sealPage(targetPage);
    } else {
      if (
        activeTailPage !== null &&
        activeTailPage.bytes !== null &&
        activeTailPage.usedPayloadBytes + recordLength >
          activeTailPage.bytes.byteLength
      ) {
        sealPage(activeTailPage);
      }

      if (activeTailPage === null) {
        activeTailPage = allocatePage(pageSizeBytes);
      }

      targetPage = activeTailPage;
      byteOffset = targetPage.usedPayloadBytes;
      targetPage.bytes?.set(storedBytes, byteOffset);
      targetPage.usedPayloadBytes += recordLength;
      targetPage.rowCount += 1;
      targetPage.entryCount += 1;

      if (
        targetPage.bytes !== null &&
        targetPage.usedPayloadBytes === targetPage.bytes.byteLength
      ) {
        sealPage(targetPage);
      }
    }

    metadata.append(
      targetPage.pageId,
      byteOffset,
      recordLength,
      typeCode,
      encoding,
      timestampMs,
      nextRowId
    );
    nextRowId += 1;
    retainedEntries += 1;
    evictToBudget();
  }

  function releaseAllPages(): void {
    for (const page of pagesById.values()) {
      page.isDisposed = true;
      page.bytes = null;
      page.compressedBytes = null;
    }
    pageQueue.clear();
    pagesById.clear();
    hotLru.clear();
    activeTailPage = null;
    compressedPagesBytes = 0;
    hotPagesBytes = 0;
  }

  function clearLazyEntriesCache(): void {
    cachedEntries = null;
    cachedEntryById = new Map<number, OutputEntry>();
    lastMaterializedPageReady = -1;
    lastMaterializedVersion = -1;
  }

  function appendBatch(batch: EngineOutputBatchPayload): void {
    if (isModelDisposed || batch.count === 0) {
      return;
    }

    let records: ReturnType<typeof readOutputBatchRecords>;
    try {
      records = readOutputBatchRecords(batch);
    } catch {
      return;
    }

    if (records.length === 0) {
      return;
    }

    for (const record of records) {
      const payloadBytes = record.payloadBytes as Uint8Array<ArrayBuffer>;
      const storedBytes = buildStoredBytes(
        record.typeCode,
        record.type,
        payloadBytes
      );
      ingestRecord(
        record.typeCode,
        record.encoding,
        record.timestampMs,
        storedBytes
      );
    }

    scheduleFlush();
  }

  function appendEntry(type: string, data: unknown): void {
    if (isModelDisposed) {
      return;
    }

    const typeCode = resolveOutputTypeCode(type);
    const { encoding, payloadBytes } = encodeEntryPayload(data);
    const storedBytes = buildStoredBytes(typeCode, type, payloadBytes);

    ingestRecord(typeCode, encoding, Date.now(), storedBytes);
    scheduleFlush();
  }

  function getGeneration(): number {
    return arenaGeneration;
  }

  function getRowId(index: number): number {
    const slot = metadata.resolveSlot(index);
    return slot === -1 ? -1 : metadata.rowIds[slot];
  }

  function getRowRepeatCount(index: number): number {
    const slot = metadata.resolveSlot(index);
    return slot === -1 ? 0 : metadata.repeatCounts[slot];
  }

  function getRowTypeCode(index: number): number {
    const slot = metadata.resolveSlot(index);
    return slot === -1 ? -1 : metadata.typeCodes[slot];
  }

  function readRowAtIndex(
    index: number,
    shouldLoadColdPage: boolean
  ): OutputRowResult | undefined {
    const slot = metadata.resolveSlot(index);
    if (slot === -1) {
      return undefined;
    }

    const id = metadata.rowIds[slot];
    const page = pagesById.get(metadata.pageIds[slot]);
    if (!page || page.isDisposed) {
      return undefined;
    }

    if (page.bytes === null) {
      if (shouldLoadColdPage) {
        decompressColdPage(page);
      }
      return { id, status: "loading" };
    }

    if (shouldLoadColdPage && page.isSealed) {
      touchHotPage(page);
    }

    const offset = metadata.byteOffsets[slot];
    const byteLength = metadata.byteLengths[slot];
    const decoded = decodeArenaRow(
      metadata.typeCodes[slot],
      metadata.encodings[slot],
      page.bytes.subarray(offset, offset + byteLength)
    );

    return {
      data: decoded.data,
      id,
      repeatCount: metadata.repeatCounts[slot],
      status: "ready",
      timestamp: metadata.timestamps[slot],
      type: decoded.type,
    };
  }

  function readRow(index: number): OutputRowResult | undefined {
    return readRowAtIndex(index, true);
  }

  function entries(): readonly OutputEntry[] {
    const currentVersion = version();
    const currentPageReady = pageReadyVersion();
    const committedCount = rowCount();

    if (
      cachedEntries !== null &&
      currentVersion === lastMaterializedVersion &&
      currentPageReady === lastMaterializedPageReady
    ) {
      return cachedEntries;
    }

    const nextEntries: OutputEntry[] = [];
    const nextCache = new Map<number, OutputEntry>();
    const limit = Math.min(committedCount, metadata.retainedRowCount);

    // Avoid touching the hot LRU or triggering cold decompression here to prevent thrash loops past hotPageCacheCapacity.
    for (let index = 0; index < limit; index += 1) {
      const row = readRowAtIndex(index, false);
      if (!row) {
        continue;
      }
      if (row.status === "loading") {
        nextEntries.push({
          data: "Loading…",
          id: row.id,
          timestamp: 0,
          type: "system",
        });
        continue;
      }

      const previous = cachedEntryById.get(row.id);
      if (previous && previous.repeatCount === row.repeatCount) {
        nextCache.set(row.id, previous);
        nextEntries.push(previous);
        continue;
      }

      const entry: OutputEntry = {
        data: row.data,
        id: row.id,
        repeatCount: row.repeatCount,
        timestamp: row.timestamp,
        type: row.type,
      };
      nextCache.set(row.id, entry);
      nextEntries.push(entry);
    }

    cachedEntryById = nextCache;
    cachedEntries = nextEntries;
    lastMaterializedVersion = currentVersion;
    lastMaterializedPageReady = currentPageReady;
    return nextEntries;
  }

  function setMaxMemoryBytes(bytes: number): void {
    if (isModelDisposed) {
      return;
    }

    const nextLimit = normalizeBudgetBytes(bytes, -1);
    if (nextLimit < 1) {
      return;
    }

    const previousRetainedCount = metadata.retainedRowCount;
    maxMemoryBytes = nextLimit;
    evictToBudget();

    const hasPendingFlush = hasPendingUpdates || rafId !== null;
    cancelPendingFlush();
    hasPendingUpdates = false;

    if (
      hasPendingFlush ||
      metadata.retainedRowCount !== previousRetainedCount
    ) {
      setRowCount(metadata.retainedRowCount);
      setVersion((prev) => prev + 1);
    }
    setStats(buildStatsSnapshot());
  }

  function clearEntries(): void {
    cancelPendingFlush();
    hasPendingUpdates = false;
    arenaGeneration += 1;
    releaseAllPages();
    metadata.reset();
    evictedEntries = 0;
    retainedEntries = 0;
    nextRowId = 0;
    clearLazyEntriesCache();
    setRowCount(0);
    setVersion((prev) => prev + 1);
    setStats(buildStatsSnapshot());
  }

  function dispose(): void {
    cancelPendingFlush();
    hasPendingUpdates = false;
    isModelDisposed = true;
    arenaGeneration += 1;
    releaseAllPages();
    metadata.reset();
    clearLazyEntriesCache();
  }

  return {
    appendBatch,
    appendEntry,
    clearEntries,
    dispose,
    entries,
    getGeneration,
    getRowId,
    getRowRepeatCount,
    getRowTypeCode,
    pageReadyVersion,
    readRow,
    rowCount,
    setMaxMemoryBytes,
    stats,
    version,
  };
}
