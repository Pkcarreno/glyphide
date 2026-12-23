# Specification: Drop-Free Batched Log Pipeline, Binary Arena, and Scalable Virtual Console

- **Scope**: `@glyphide/rpc-protocol`, `@glyphide/orchestrator`, `@glyphide/quickjs-engine`, `@glyphide/micropython-engine`, `@glyphide/integration-tests`, and `apps/editor`
- **Reference**: `docs/research/log-output-strategy.md` and `GLOSSARY.md`

---

## Problem Statement

Glyphide currently limits console output through two hard count caps: a worker-side rate limiter (`OutputRateLimiter`, 5,000 messages per second) and a main-thread rolling array (`DEFAULT_MAX_OUTPUT_ENTRIES = 5000`). High-volume scripts such as `fibonacci(40)` (2.25M+ logs over 30 seconds) lose nearly all output while still causing main-thread stalls.

Six root bottlenecks force these aggressive drops:

1. **Unbatched worker IPC.** Workers invoke `self.postMessage` once per allowed log. A 2,000-log burst creates 2,000 macrotasks and produces 2 Long Animation Frames (`floodLoafCount = 2` in `apps/editor/e2e/baseline.json`).
2. **Triple serialization in QuickJS.** `console-ast-builder.ts` builds `ConsoleToken[]` and calls `JSON.stringify` inside WASM before the rate limiter runs, then `quickjs-adapter.ts` calls `JSON.parse` on the worker before Structured Clone runs across `postMessage`. `tokenize()` also lacks depth and size limits.
3. **Suboptimal Message Bus dispatch and flush ordering.** `MessageBus.#handleMessage` tests `Ok`, `Fail`, and `Request` guards before `Notification`, even though output notifications make up over 99% of traffic. Both engine adapters also flush suppressed notices in `finally` after sending the `RUN` response.
4. **JS object heap bloat and O(N) projection rebuilds.** Each retained log allocates ~450 to 600 bytes of JS objects. Rolling eviction at 5,000 rows resets `getCommonPrefixLength` to `0` in `console-projection.ts`, rebuilding a 5,000-entry `Map` and re-flattening all entries every frame.
5. **O(N) `VirtualList` layout recomputation.** `VirtualList.tsx` allocates a new `Float64Array(N)` and `Set(N)` on every append or row resize.
6. **Browser CSS height ceiling.** `VirtualList.tsx` sets raw pixel height on one spacer element. At 24 px per row, 2.1M rows require 50.4M px, exceeding both Firefox (`17.89M px` via `nscoord`) and Chromium (`33.55M px` via `kIntMaxForLayoutUnit`).

---

## Solution

Replace count-based rate drops with an end-to-end, byte-budgeted binary pipeline across two phases (leaving a separate Log Store Worker and OPFS out of scope for this milestone):

1. **Worker-side binary batching and compact encoding.** Remove `OutputRateLimiter` from QuickJS and MicroPython. Batch logs inline every 16 ms or 64 KB (plus mandatory flush before the `RUN` response) into transferable `ArrayBuffer` frames sent via `ENGINE.OUTPUT_BATCH`. Encode QuickJS primitive arguments directly in compact binary tags, pass collection JSON through without worker-side `JSON.parse`, and cap single-log recursion depth and payload size.
2. **Transferable Transport and fast-path Message Bus.** Support optional transfer lists on `RpcTransport.postMessage`, check notification envelopes first in `MessageBus.#handleMessage`, and expose `onOutputBatch` on `EngineOrchestrator` with automatic decode fallback to `onOutput`.
3. **Paged binary arena with cold-page compression.** Replace the 5,000-entry JS array in `OutputModel` with 256 KB `Uint8Array` pages, typed-array row metadata, consecutive duplicate folding `(×N)`, async `CompressionStream("deflate-raw")` compression on cold pages, and O(1) oldest-page ring eviction governed by a session-scoped `maxOutputMemory` engine parameter (default 64 MB).
4. **Lazy projection, O(1)-append `VirtualList`, and sticky auto-tail.** Track group boundaries sparsely, decode visible rows lazily with an LRU cache, replace O(N) `VirtualList` arrays with a sparse measured-height delta index plus virtual scroll scaling (`≤ 10,000,000 px`), and add sticky auto-tail and memory stats to `ConsolePane`.

---

## User Stories

1. As an editor user running high-volume scripts (such as `fibonacci(40)`), I want 100% of logs retained within the memory budget, so that useful output is never dropped by an arbitrary per-second cap.
2. As an editor user running a runaway loop, I want the console to evict only the oldest pages when the memory budget fills, so that the browser stays responsive and the latest output remains visible.
3. As an editor user, I want a `Max Output Memory (MB)` parameter in `EngineSettingsModal` (16–512 MB, default 64 MB, resetting on page refresh), so that output memory works just like `Execution Timeout (s)`.
4. As an editor user logging primitives (`console.log("inner value", 40)`), I want exact `ConsoleTokenView` colors and formatting preserved, so that binary encoding causes zero visual regressions.
5. As an editor user logging a huge nested object, I want explicit `[Truncated]` markers beyond safe depth and key limits, so that one giant object cannot freeze or crash the tab.
6. As an editor user running repeated identical logs (`console.log("ping")`), I want consecutive duplicates collapsed with a `(×N)` badge, so that repetitive loops stay compact without losing count.
7. As an editor user watching live output, I want sticky auto-tail that follows new logs at the bottom and pauses the moment I scroll up, so that streaming logs stay readable.
8. As an editor user scrolling across 2M+ rows in Firefox or Chromium, I want smooth scrollbar access all the way to the last line, so that browser CSS height limits never clip output.
9. As an editor user jumping far back into older compressed logs, I want a brief fixed-height placeholder while the cold page decodes, so that scroll position never jumps or freezes.
10. As a protocol maintainer, I want `ENGINE.OUTPUT` preserved alongside the new `ENGINE.OUTPUT_BATCH`, so that `MockEngineAdapter`, single system messages, and JSON-RPC 2.0 conformance tests stay green.
11. As an orchestrator caller using only `onOutput`, I want `ENGINE.OUTPUT_BATCH` decoded automatically into `onOutput` calls, so that existing consumers work without changes.
12. As a performance engineer, I want `eval:perf` to measure high-volume bursts (50,000+ unique logs and nested objects) with zero Long Animation Frames on the 2,000-line baseline, so that regressions surface early.

---

## Implementation Decisions

### 1. Protocol Contract, Binary Batch Format, and Runtime Guards (`@glyphide/rpc-protocol`)

- Keep `@glyphide/rpc-protocol` pure with zero external dependencies.
- Keep `EngineMethod.Output` (`"ENGINE.OUTPUT"`) and `EngineOutputPayload` unchanged for backwards compatibility with `MockEngineAdapter`, system notices, and JSON-RPC 2.0 conformance tests.
- Add `EngineMethod.OutputBatch = "ENGINE.OUTPUT_BATCH"` and map it in `EngineToHostNotifications`.
- Define `EngineOutputBatchPayload`:
  - `buffer: ArrayBuffer`
  - `byteLength: number`
  - `count: number`
- Export `isEngineOutputBatchPayload(value)` checking that `value` is a plain object with own `buffer instanceof ArrayBuffer`, finite non-negative integer `byteLength <= buffer.byteLength`, and finite non-negative integer `count`.
- Replace `maxOutputRate?: number` in `EngineInitParams` with `maxOutputMemory?: number` (bytes; default `64 * 1024 * 1024`).
- Define a deterministic, little-endian binary batch codec (`encodeOutputBatch` / `decodeOutputBatch` / incremental `OutputBatchWriter`) in `@glyphide/rpc-protocol`:
  - **Batch header (8 bytes):** `magic` (2 B, `0x47 0x4C`), `version` (1 B, `1`), `flags` (1 B, reserved `0`), `recordCount` (`Uint32`, 4 B).
  - **Per-record header (10 bytes + payload):**
    - `typeCode` (`Uint8`, 1 B): fixed enum mapping known output types (`log`, `warn`, `error`, `info`, `debug`, `table`, `group`, `groupCollapsed`, `groupEnd`, `timeLog`, `timeEnd`, `count`, `assert`, `trace`, `stdout`, `stderr`, `system`, plus `custom = 255` with length-prefixed UTF-8 type string).
    - `encoding` (`Uint8`, 1 B): `0 = plainUtf8Text`, `1 = binaryPrimitiveTokens`, `2 = rawQuickJsJsonTokens`.
    - `timestampDeltaMs` (`Uint32`, 4 B): delta relative to batch start timestamp (stored once or per record via `Float64` base timestamp in batch header — extend batch header to 16 bytes to hold `baseTimestampMs: Float64`).
    - `payloadByteLength` (`Uint32`, 4 B).
  - **Compact binary primitive token stream (`encoding = 1`):**
    - `tokenCount` (`Uint16`) followed by tagged tokens: `NULL (0)`, `UNDEFINED (1)`, `BOOL_FALSE (2)`, `BOOL_TRUE (3)`, `INT32 (4, Int32)`, `FLOAT64 (5, Float64)`, `STRING (6, Uint32 byteLen + UTF-8 bytes)`, `BIGINT (7, Uint32 byteLen + UTF-8 bytes)`.
    - Decodes directly to standard `ConsoleToken[]` objects so `ConsoleTokenView` needs zero visual changes.

### 2. Transport Transferables, Fast-Path Message Bus, and Orchestrator (`@glyphide/orchestrator`)

- Extend `RpcTransport.postMessage` signature to `postMessage: (message: unknown, transfer?: Transferable[]) => void`.
- Extend worker adapter `NotificationHandler` to `(method: string, params?: object, transfer?: Transferable[]) => void`.
- Update `quickjs-worker.ts` and `micropython-worker.ts` to forward `transfer` to `self.postMessage(envelope, transfer)` when provided, achieving O(1) zero-copy ownership transfer of batch `ArrayBuffer` payloads.
- Keep `DirectTransport` delivering the `ArrayBuffer` directly in-process without detaching or cloning.
- Optimize `MessageBus.#handleMessage` to check `!("id" in data)` first and run `isJsonRpcNotification` before `isJsonRpcOk`, `isJsonRpcFail`, and `isJsonRpcRequest`, preserving identical validation semantics and malformed-envelope rejection.
- Add optional `onOutputBatch?: (batch: EngineOutputBatchPayload) => void` to `OrchestratorEvents`.
- When `EngineOrchestrator` receives a valid `ENGINE.OUTPUT_BATCH` notification:
  - If `onOutputBatch` is registered, pass the payload directly without decoding.
  - Otherwise, decode the batch records into standard `EngineOutputPayload` objects and invoke `onOutput` for each record so existing callers stay compatible.

### 3. Worker Batching, Compact Serialization, and Truncation (`@glyphide/quickjs-engine`, `@glyphide/micropython-engine`)

- Remove `OutputRateLimiter` (`output-rate-limiter.ts` and `output-rate-limiter.spec.ts`) from both engines.
- Replace `maxOutputRate` with `maxOutputMemory` in `QuickJSEngineConfig` and `MicropythonEngineConfig` (default `64 * 1024 * 1024`).
- Validate `maxOutputMemory` during `#handleInit`: must be a finite number `> 0` and `<= 1024 * 1024 * 1024` (1 GB); echo confirmed `maxOutputMemory` in the `INIT` result.
- Implement inline batch flushing in both adapters using `OutputBatchWriter`:
  - Flush when buffered payload bytes reach **64 KB** OR **16 ms** elapsed since the previous flush.
  - Amortize clock reads by checking `performance.now()` every **32 emits** (always checking on the first emit of a new batch).
  - Flush any remaining buffered records synchronously **before** calling `this.#sendResponse(...)` on both success and error paths of `#handleRun`, eliminating the current `finally`-after-response ordering bug.
  - On `dispose()` or `#handleReset()`, reset the batch writer without flushing stale data.
- Accept that hard destruction via `Interrupt` (`worker.terminate()` on Stop button or MicroPython timeout) can lose at most the current unflushed `≤ 16 ms / 64 KB` batch.
- Upgrade QuickJS `console-ast-builder.ts` and `quickjs-adapter.ts`:
  - Add a **primitive fast path** in `console-ast-builder.ts` when all formatted arguments are primitive values (`string`, `number`, `boolean`, `null`, `undefined`, `bigint`). Emit them through a dedicated host binding (or lightweight flat format) straight into the `binaryPrimitiveTokens` encoding without `WeakSet`, AST object allocation, `JSON.stringify`, or worker `JSON.parse`.
  - For logs containing non-primitive values (`object`, `array`, `map`, `set`, `error`, `date`, `regexp`, `function`, `symbol`, `promise`, `table`), pass the raw JSON string from WASM directly into the `rawQuickJsJsonTokens` UTF-8 bytes of the batch buffer. **Remove `JSON.parse(json)` from `quickjs-adapter.ts` completely.**
  - Enforce **per-log truncation caps** inside `tokenize()` in `console-ast-builder.ts`:
    - Maximum recursion depth: `8` (deeper collections emit `{ type: "string", value: "[Truncated: max depth]" }` or a dedicated truncated marker).
    - Maximum entries per object, array, map, or set: `1,000` (append a truncation marker showing remaining count).
    - Maximum string length per token: `65,536` characters (slice and append `… [Truncated]`).
- Upgrade MicroPython `micropython-adapter.ts`:
  - Write `stdout` and `stderr` strings directly into the shared `OutputBatchWriter` with `encoding = plainUtf8Text` and flush using the exact same `16 ms / 64 KB` + pre-response rules.

### 4. Main-Thread Binary Arena, Cold Compression, and Eviction (`apps/editor` — `OutputModel`)

- Refactor `createOutputModel` in `apps/editor/src/core/models/output.ts` from a flat `OutputEntry[]` array to an append-only **paged binary arena**:
  - **Payload pages:** fixed **256 KB** `Uint8Array` chunks (`PAGE_SIZE_BYTES = 256 * 1024`). A single log larger than 256 KB receives a dedicated oversized page.
  - **Row metadata index:** growable parallel typed arrays (`Int32Array` / `Uint32Array` / `Uint8Array` / `Float64Array`, doubling capacity on growth):
    - `pageId`, `byteOffset`, `byteLength`, `typeCode`, `encoding`, `timestamp`, `repeatCount`, and `rowId` (monotonic stable key across evictions).
  - **Ingestion API:**
    - `appendBatch(batch: EngineOutputBatchPayload)`: decodes batch headers in O(batch count), appends payload bytes directly into the active 256 KB page (splitting across pages when full), and updates typed metadata in O(1) amortized per row.
    - `appendEntry(type: string, data: unknown)`: encodes single main-thread/system/Mock entries into the same arena.
    - Schedule a single `requestAnimationFrame` to bump the reactive `version` and `rowCount` signals so SolidJS never re-renders more than once per frame during floods.
- **Consecutive duplicate folding `(×N)`:**
  - Before appending a new row, if `typeCode` is not a group marker (`group`, `groupCollapsed`, `groupEnd`), compare `(typeCode, encoding, byteLength)` and payload bytes against the immediately preceding row (while in the active hot page).
  - If identical, increment `repeatCount` on the previous row and write zero new payload bytes.
- **Async cold-page compression (`CompressionStream("deflate-raw")`):**
  - When a 256 KB page seals (is full and no longer the active tail page), keep it uncompressed while inside the **8-page (~2 MB) hot LRU cache**.
  - When a sealed page leaves the 8-page hot LRU cache, compress its `Uint8Array` asynchronously via `new CompressionStream("deflate-raw")`, replace the uncompressed reference with the smaller compressed `Uint8Array`, and update `usedBytes`.
  - When a reader requests a row from a compressed cold page not in the 8-page LRU:
    - Return a `{ status: "loading", id }` sentinel synchronously so `VirtualList` never blocks.
    - Trigger one deduplicated `DecompressionStream("deflate-raw")` decode, insert the decoded page into the 8-page LRU (re-compressing or dropping the oldest evicted LRU copy because the compressed copy stays retained or re-compressible), and bump a reactive `pageReadyVersion` signal so the visible rows re-render in `~0.5–1 ms`.
  - If `CompressionStream` is unavailable in an environment (such as minimal test runtimes), keep pages uncompressed transparently.
- **Byte-budget enforcement (`maxOutputMemory`, default 64 MB):**
  - Expose `setMaxMemoryBytes(bytes: number)` on `OutputModel`.
  - Track exact `usedBytes = hotPagesBytes + compressedPagesBytes + activeMetadataBytes`.
  - Whenever `usedBytes > maxMemoryBytes` (during append or after `setMaxMemoryBytes` shrinks the limit), **ring-evict whole oldest pages in O(1)** (dropping all rows belonging to those pages by advancing `headRowIndex`), increment `stats.evictedEntries` (sum of `repeatCount` of dropped rows), and compact metadata arrays only when dead prefix exceeds 50% of allocated index capacity.
  - Update `OutputStats` to report `{ evictedEntries, retainedEntries, usedBytes, maxMemoryBytes }`.

### 5. Sparse Group Projection, Scalable `VirtualList`, and `ConsolePane` UX (`apps/editor`)

- **Sparse group projection (`apps/editor/src/helpers/console-projection.ts`):**
  - Replace eager `FormattedEntry[]` and `FlatConsoleItem[]` materialization with an indexed projection over `OutputModel`:
    - Record only group boundary rows (`group`, `groupCollapsed`, `groupEnd`) in a compact list of group spans.
    - When no groups are collapsed (and no `groupEnd` rows exist), `visibleCount === retainedRowCount` and `resolveRawIndex(visibleIndex) === headRowIndex + visibleIndex` in **O(1)** time and **O(1)** extra memory.
    - When groups exist, compute visible-to-raw index mapping over the sparse group spans in O(log G) where `G` is group count, ignoring orphaned `groupEnd` calls from evicted pages gracefully at depth 0.
    - Decode UTF-8 / binary primitive tokens / raw JSON tokens and run `OutputFormatter.format` **lazily inside `getVisibleItem(visibleIndex)`**, backed by a bounded **256-row LRU cache**.
- **Scalable `VirtualList` (`apps/editor/src/components/atoms/VirtualList.tsx`):**
  - Support indexed data sources (`count: number`, `getItem(index)`, `getKey(index)`) in addition to (or replacing) raw `items: T[]` so `ConsolePane` never slices or passes multi-million-element arrays.
  - Replace the per-update `new Float64Array(N)` and `new Set(N)` recomputation with a **sparse measured-height delta index** (storing only rows whose `ResizeObserver` height differs from `defaultItemHeight`).
    - Total logical height = `count * defaultItemHeight + totalDelta`. Appending 10,000 rows runs in **O(1)**.
    - Computing `offset(index)` and binary searching `scrollTop -> startIndex` runs in **O(log M)** where `M` is the number of non-default-height measured rows.
  - **Virtual scroll scaling:**
    - Clamp physical spacer `div` height to `MAX_PHYSICAL_SCROLL_HEIGHT = 10_000_000` px (safely below Firefox `17.89M px` and Chromium `33.55M px`).
    - When `totalLogicalHeight <= MAX_PHYSICAL_SCROLL_HEIGHT`, physical scroll equals logical scroll 1:1.
    - When `totalLogicalHeight > MAX_PHYSICAL_SCROLL_HEIGHT`, map `scrollTop` proportionally to `logicalScrollTop` and position visible rows relative to the current viewport anchor (`physicalRowTop = scrollTop + (logicalRowTop - logicalScrollTop)`) so every row up to millions of lines renders cleanly without CSS coordinate clipping.
  - **Sticky auto-tail:**
    - Add an optional `autoTail?: boolean` prop (enabled by `ConsolePane`).
    - Track `isPinnedToBottom` (true initially and whenever the user scrolls within 1 row of the bottom; flips to false immediately on upward user scroll).
    - When `isPinnedToBottom` is true and new rows arrive, advance `scrollTop` to the bottom on the animation frame without forcing synchronous layout thrash.
- **`ConsolePane` and `EngineSettingsModal` (`apps/editor`):**
  - Render a compact `(×N)` repeat badge on rows where `repeatCount > 1`.
  - Render a fixed-height `24 px` subtle placeholder row when `getVisibleItem` returns a `loading` sentinel for a cold page being decompressed.
  - Header omitted badge: display `(${formatCompactCount(stats.evictedEntries)} omitted)` only when `stats.evictedEntries > 0`, with tooltip showing retained line count, omitted count, and memory usage (`${retained} lines · ${usedMB} MB / ${maxMB} MB`).
  - Update `apps/editor/src/core/engine/registry.ts`:
    - Replace `maxOutputRate: 5000` with `maxOutputMemory: 64 * 1024 * 1024` in `defaultInitParams` for both `quickjs` and `micropython`.
    - Replace the `maxOutputRate` parameter descriptor with `maxOutputMemory` (`label: "Max Output Memory (MB)"`, `inputType: "compact-number"`, `inputProps: { min: 16, max: 512, step: 16 }`, `toView: (val) => Number(val) / (1024 * 1024)`, `toModel: (val) => Number(val) * 1024 * 1024`).
    - Keep session-only lifecycle (resets to 64 MB on page refresh via `EngineModel`, matching `timeout`).
  - Wire `EngineOrchestrator` in `apps/editor/src/core/models/engine.ts` to pass `onOutputBatch: deps.output.appendBatch` alongside `onOutput: handleOutput`, and sync the confirmed `maxOutputMemory` from resolved engine `initParams` into `deps.output.setMaxMemoryBytes(...)`.

---

## Testing Decisions

### Principles

- Test observable contracts at package boundaries (codec round-trips, worker batch delivery, memory eviction invariants, virtual scroll scaling, and end-to-end browser performance).
- Keep all existing JSON-RPC 2.0 conformance, security, and rendering tests passing with zero regressions.

### Seams

1. **Protocol & Binary Codec Seam (`@glyphide/rpc-protocol`).**
   - Unit and property/fuzz tests for `OutputBatchWriter`, `decodeOutputBatch`, primitive binary token round-trips (including NaN, Infinity, -0, negative ints, unicode strings, empty strings, BigInt), raw JSON passthrough, and adversarial malformed `ArrayBuffer` rejection in `isEngineOutputBatchPayload`.
2. **Transport, Bus & Orchestrator Seam (`@glyphide/orchestrator`).**
   - Tests verifying `WorkerTransport` passes transfer lists, `DirectTransport` delivers binary batches in-process, `MessageBus` fast-path preserves all malformed-envelope rejections, and `EngineOrchestrator` routes `ENGINE.OUTPUT_BATCH` to `onOutputBatch` or falls back to `onOutput`.
3. **Engine Adapter Seams (`@glyphide/quickjs-engine`, `@glyphide/micropython-engine`).**
   - Remove `output-rate-limiter.spec.ts`.
   - Verify 100% log retention across bursts > 5,000 logs, flush ordering strictly before `RUN` response (success and error/timeout), `maxOutputMemory` init validation, QuickJS primitive fast-path token fidelity, and per-log truncation caps (depth > 8, > 1,000 keys, > 64 KB string).
4. **Editor Model, Projection & Component Seams (`apps/editor`).**
   - `output.test.ts`: batch ingestion, consecutive duplicate folding `(×N)` (including group exclusion), cold-page `deflate-raw` compression + LRU decompression + loading sentinel, and O(1) oldest-page ring eviction when exceeding `maxOutputMemory` or shrinking budget dynamically.
   - `console-projection.test.ts`: sparse group toggling, O(1) flat identity mapping, lazy LRU decoding, and evicted group start handling.
   - `VirtualList.test.tsx` & `ConsolePane.test.tsx`: dynamic height delta updates, virtual scroll scaling above `10,000,000 px` (verifying row #2,000,000 reaches the viewport), sticky auto-tail pause/resume, repeat badge `(×N)`, and updated `EngineSettingsModal` `Max Output Memory (MB)` control.
5. **Performance Evaluation Seam (`apps/editor/e2e/eval-perf.ts`).**
   - Run `pnpm eval:perf` and `pnpm eval:diff` before and after implementation.
   - Expand `eval-perf.ts` with stress benchmarks:
     - Existing 2,000-line flood (`floodLoafCount` target: 0).
     - 50,000-line unique burst (verify 0 omitted entries, measure run time and CDP `JSHeapUsedSize` delta).
     - 5,000 nested object logs (verify lazy `JSON.parse` savings).
     - `fibonacci`-style sustained burst + Stop button interrupt responsiveness.
   - Run `pnpm eval:size` and adjust `Engine Workers JS` budget in `apps/editor/.size-limit.json` only if needed (keeping bundle overhead minimal).

---

## Out of Scope

- Phase 3: Dedicated Log Store Worker connected via `MessagePort` and OPFS (`FileSystemSyncAccessHandle`) disk spillover.
- `SharedArrayBuffer` + `Atomics.wait()` backpressure (blocked by GitHub Pages COOP/COEP constraints).
- Exporting or downloading full console output (`.txt` / `.ndjson`) from `ConsolePane`.
- Replacing virtualized DOM rendering with `<canvas>` or WebGL.
- Persisting `maxOutputMemory` across page reloads in `localStorage`.

---

## Further Notes

- Supporting architectural analysis, browser layout limits, and memory math live in `docs/research/log-output-strategy.md`.
- Vocabulary (`Transport`, `Message Bus`, `Terminate`, `Interrupt`, `Abort`) follows `GLOSSARY.md`.
- Once Phase 1 and Phase 2 are measured in production with `fibonacci(40)` workloads, Phase 3 (Log Store Worker + OPFS) can reuse the exact same binary batch format and paged arena index without changing the engine protocol.
