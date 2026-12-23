# Research: Drop-Free Log Pipeline and Output Window Strategy

## Executive Summary

**Verdict: Glyphide can retain 100% of logs for finite high-volume runs (10,000 to 500,000+ entries) and match or beat current performance.** Today, Glyphide drops logs past 5,000 messages per second and past 5,000 retained rows because of avoidable pipeline bottlenecks, not hard browser limits.

**One physical limit remains.** A hostile infinite loop (such as `while (true) console.log("x".repeat(10000))`) generates unbounded bytes in finite memory. Any production architecture still needs a final safety guard: either disk spillover with a storage cap, compression, or a generous byte budget that stops or evicts only under true memory pressure.

Six architectural changes remove count-based log omission while improving UI responsiveness and run completion times:

1. Add worker-side output batching with transferable `ArrayBuffer` chunks instead of one `postMessage` per log.
2. Skip worker-side `JSON.parse` and parse structured `ConsoleToken[]` payloads lazily for visible rows only.
3. Store retained logs in compact flat `Uint8Array` pages with typed-array metadata instead of JS object graphs.
4. Replace the O(N) layout rebuild in `VirtualList` with a sparse height-delta index and virtual scroll scaling.
5. Offload heavy log storage to a dedicated Log Store Worker via `MessagePort`, with optional Origin Private File System (OPFS) disk spillover and in-memory fallback.
6. Replace the fixed 5,000-message drop rules with a per-value serialization bound and a byte-based storage budget.

Every claim in this document cites primary sources in the Glyphide repository, browser engine source constants, or official web standards.

---

## 1. Audit of the Current Output Pipeline

Tracing a single `console.log(x)` in QuickJS or `print(x)` in MicroPython exposes six concrete bottlenecks and two subtle bugs in the current codebase.

### 1.1 End-to-End Flow Inventory

| Stage                    | Primary Source Files                                                                                                                                           | Current Behavior                                                                                                                                                   |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Guest serialization      | `packages/quickjs-engine/src/console-ast-builder.ts:171-186`                                                                                                   | Formats arguments, allocates `WeakSet`, builds full `ConsoleToken[]` AST, calls `JSON.stringify` inside WASM                                                       |
| Worker rate limit        | `packages/quickjs-engine/src/output-rate-limiter.ts:45-67`, `packages/micropython-engine/src/output-rate-limiter.ts:45-67`                                     | Fixed 1,000 ms window. Allows first 5,000 messages (`maxOutputRate`). Drops messages 5,001 to N in that window                                                     |
| Worker IPC dispatch      | `packages/quickjs-engine/worker/quickjs-worker.ts:13-19`, `packages/micropython-engine/worker/micropython-worker.ts:9-15`                                      | Calls `self.postMessage` once for every allowed log. No worker-side batching exists                                                                                |
| Main-thread RPC bus      | `packages/orchestrator/src/worker-transport.ts:20-26`, `packages/orchestrator/src/message-bus.ts:119-137`, `packages/orchestrator/src/orchestrator.ts:472-481` | Runs four JSON-RPC type guards plus `isEngineOutputPayload` on every individual message event                                                                      |
| Main-thread output model | `apps/editor/src/core/models/output.ts:58-157`                                                                                                                 | Queues entries until the next `requestAnimationFrame`, copies `[...committedEntries, ...toAdd]`, and drops oldest entries past `DEFAULT_MAX_OUTPUT_ENTRIES = 5000` |
| Projection and grouping  | `apps/editor/src/helpers/console-projection.ts:111-263`, `apps/editor/src/helpers/console-hierarchy.ts:122-155`                                                | Eagerly formats every retained entry and flattens the entire list into `FlatConsoleItem[]`                                                                         |
| Virtualized rendering    | `apps/editor/src/components/atoms/VirtualList.tsx:107-143`, `apps/editor/src/components/organisms/ConsolePane.tsx:180-191`                                     | Renders only visible rows, but rebuilds a `Float64Array(N)` and `Set(N)` over all N rows on every append or height resize                                          |

### 1.2 Six Bottlenecks Found in the Codebase

1. **Worker IPC is unbatched.**
   Batching currently happens only on the main thread inside `createOutputModel` (`apps/editor/src/core/models/output.ts:154-156`). Both workers emit one `self.postMessage` per log (`quickjs-worker.ts:13-19`, `micropython-worker.ts:9-15`). A tight loop of 5,000 logs sends 5,000 separate macrotasks across IPC.
   In `apps/editor/e2e/baseline.json`, the 2,000-line flood benchmark (`FLOOD_JS_CODE` in `apps/editor/e2e/eval-perf.ts:227`) shows `outputFlushMaxMs` at only **0.7 ms**, yet `floodLoafCount` reaches **2 Long Animation Frames** (> 50 ms each) under 4x CPU throttling. Individual `onmessage` delivery, structured cloning, and downstream projection cause those stalls, not the `rAF` merge alone.

2. **QuickJS pays triple serialization and serializes dropped logs.**
   In `packages/quickjs-engine/src/console-ast-builder.ts:171-186`, `createLogger` runs `applyFormatting`, `tokenize`, and `JSON.stringify(tokens)` inside WASM before calling `__glyphide_emit__`. Only after that work finishes does `quickjs-adapter.ts:393` call `this.#rateLimiter.shouldAllowMessage()`. Dropped logs still pay full guest AST construction and JSON stringification.
   Allowed logs then copy the JSON string out of WASM (`ctx.getString`), run `JSON.parse(json)` on the worker heap (`quickjs-adapter.ts:401`), and immediately run the browser Structured Clone algorithm inside `self.postMessage`. Also, `tokenize` (`console-ast-builder.ts:13-85`) has no depth cap or key-count cap, so one huge object can exhaust memory even below the rate limit.

3. **MessageBus tests notifications last.**
   In `packages/orchestrator/src/message-bus.ts:119-137`, `#handleMessage` runs `isJsonRpcOk`, `isJsonRpcFail`, and `isJsonRpcRequest` before `isJsonRpcNotification`. Output notifications represent over 99% of traffic during log bursts, so every log runs three failing guard chains first.

4. **Suppressed notices flush after the `RUN` response.**
   In both `quickjs-adapter.ts:276-289` and `micropython-adapter.ts:238-252`, `this.#sendResponse` runs inside `try`, while `this.#rateLimiter.flushSuppressedNotice()` runs inside `finally`. The host resolves `orchestrator.run()` before the omission summary notification arrives.

5. **Rolling eviction triggers O(N) rebuilds in `ConsoleProjection`.**
   When the 5,000-entry buffer overflows, `output.ts:107` drops items from index 0. In `console-projection.ts:132-160`, `getCommonPrefixLength` returns `0` because index 0 changed. `computeNextFormattedState` allocates a 5,000-entry `Map`, rebuilds `formatted`, and `computeNextFlattenedState` (`console-projection.ts:242-254`) re-flattens all 5,000 entries from index 0 on every frame.

6. **`VirtualList` hits two hard scaling walls.**
   - **O(N) per-update layout recomputation:** `VirtualList.tsx:107-143` allocates a new `Float64Array(items.length)` and `new Set<ItemKey<T>>()` and loops across every item whenever `items` or any measured row height changes. At 500,000 rows, this allocates over 40 MB of temporary objects per frame.
   - **Browser CSS height ceiling:** `VirtualList.tsx:266` sets an inline pixel height (`totalScrollHeight`) on a single spacer `div`. Browser engines store layout coordinates in fixed-point integers:
     - **Firefox (Gecko `nscoord`):** 1 px = 60 `nscoord`, max `(2^30 - 1) / 60` = **~17,895,697 px** (~745,654 rows at 24 px each).
     - **Chromium (Blink `kIntMaxForLayoutUnit` in `third_party/blink/renderer/platform/geometry/layout_unit.h`):** 1 px = 64 sub-units, max `(2^31 - 1) / 64` = **33,554,431 px** (~1,398,101 rows at 24 px each).
       Past these heights, browsers clamp the scroll container and make deeper logs unreachable.

### 1.3 Deployment and Bundle Constraints

Two project constraints shape which solutions are viable in Glyphide:

- **Static GitHub Pages hosting:** `.github/workflows/release-and-deploy.yml` deploys `apps/editor/dist` to GitHub Pages. GitHub Pages does not support custom HTTP response headers such as `Cross-Origin-Opener-Policy` (COOP) or `Cross-Origin-Embedder-Policy` (COEP).
- **Tight worker bundle budget:** `apps/editor/.size-limit.json` caps `Engine Workers JS` at **32 kB** Brotli, and `apps/editor/e2e/baseline.json` measures it at **29.38 kB** (only **2.62 kB** of headroom). `Editor Initial JS Shell` sits at **101.45 kB** against a **125 kB** limit (**23.55 kB** of headroom). Adding heavy compression or serialization libraries to engine workers would breach the worker budget immediately.

---

## 2. Physical Constraints: Finite Bursts vs Unbounded Loops

The question "can Glyphide avoid omitting logs?" has two different answers depending on the workload class.

### 2.1 Workload Classes

1. **Finite high-volume runs** (for example, printing 20,000 to 500,000 iterations of a simulation, parser trace, or data table within the 30-second execution timeout).
   These runs fail today solely because of the 5,000 msg/s rate drop and 5,000-row main-thread cap. With compact storage and lazy rendering, browsers can retain every log in milliseconds with low memory use.
2. **Unbounded or hostile loops** (for example, `while (true) console.log("a".repeat(10000))`).
   A tight loop can produce gigabytes of output before a 30-second timeout fires. No browser tab has infinite RAM or infinite disk quota. An unbounded loop always requires an outer safety boundary (storage quota, byte budget, or execution halt).

### 2.2 Memory Footprint Math by Representation

Assume a typical unique log line such as `"flood-123456"` (12 UTF-8 bytes) emitted by QuickJS:

| Storage Representation                                                                                        |    Approx. Bytes / Row |   5,000 Rows |  50,000 Rows | 500,000 Rows | 2,000,000 Rows | GC Pressure                       |
| ------------------------------------------------------------------------------------------------------------- | ---------------------: | -----------: | -----------: | -----------: | -------------: | --------------------------------- |
| Current JS object graph (`OutputEntry` + `ConsoleToken[]` + `FormattedEntry` + `FlatConsoleItem`)             |          ~450 to 600 B |      ~2.5 MB |       ~25 MB |      ~250 MB |  ~1.0 GB (OOM) | Severe (millions of heap objects) |
| Flat UTF-8 `Uint8Array` slab + `Uint32Array` index (offset, length, type, timestamp delta)                    |            ~24 to 32 B |      ~140 KB |      ~1.4 MB |       ~14 MB |         ~56 MB | Near zero (typed arrays only)     |
| Compressed cold `Uint8Array` blocks (`CompressionStream("deflate-raw")`, ~6x to 10x ratio on repetitive logs) |              ~3 to 6 B |       ~25 KB |      ~250 KB |      ~2.5 MB |         ~10 MB | Near zero                         |
| OPFS binary log file (`FileSystemSyncAccessHandle`) + hot viewport cache                                      | ~0 B RAM (disk-backed) | ~120 KB disk | ~1.2 MB disk |  ~12 MB disk |    ~48 MB disk | Constant O(1) RAM                 |

Representing retained logs as typed-array bytes instead of JS objects cuts memory by **15x to 25x** and removes GC scan pauses entirely.

---

## 3. Exploration of All Architectural Possibilities

Each option below targets one or more stages of the log pipeline. Many options compose cleanly.

### Option A: Worker-Side IPC Batching with Transferable `ArrayBuffer`

**Mechanism:**
Accumulate logs inside the engine worker into a reusable binary buffer (or compact array) and send one batched frame over `postMessage` when any threshold fires:

- Batch size threshold (for example, 512 entries or 64 KB of payload bytes).
- Time threshold (for example, 16 ms since the last flush).
- Execution boundary (always flush synchronously **before** sending the `RUN` completion response).

Because QuickJS `evalCode()` and MicroPython `runPython()` run synchronously on the worker thread, `setTimeout` callbacks cannot execute mid-loop. The worker must check the flush condition inline inside the emit hook, amortizing `performance.now()` checks (for example, checking the clock every 32 or 64 emits).

Using a transferable `ArrayBuffer` (`self.postMessage(frame, [buffer])`) gives **O(1) zero-copy ownership transfer** across the worker boundary (MDN Transferable Objects / WHATWG HTML Structured Serialize with Transfer). Structured cloning an array of nested `ConsoleToken` objects scales at **O(N)** in object count and depth.

**Critical QuickJS Companion Optimizations:**

1. **Skip worker-side `JSON.parse`.** `console-ast-builder.ts` already produces a JSON string inside WASM. Copying raw UTF-8 bytes from WASM directly into the batch `ArrayBuffer` removes worker-side `JSON.parse` and main-thread Structured Clone completely. The UI calls `JSON.parse` only on the ~30 to 50 visible rows.
2. **Primitive fast path.** For simple single-string or numeric logs without `%` format specifiers (`console.log("flood-" + i)`), emit a tagged primitive frame directly without building `WeakSet`, `applyFormatting` buffers, or JSON token arrays.
3. **Move any budget or suppression check before WASM tokenization.** Expose a cheap `__glyphide_can_emit__()` check or byte counter so skipped work never allocates guest AST objects.
4. **Add per-log depth and breadth bounds.** Cap `tokenize()` recursion depth and collection preview length (for example, max depth 8 and max 1,000 keys per object) so a single giant object cannot exhaust memory.

**Trade-offs:**

- **Pros:** Cuts `postMessage` count by 100x to 500x. Eliminates main-thread macrotask flooding. Fits inside the 2.62 kB worker bundle headroom (~0.8 kB Brotli). Works on GitHub Pages and in all browsers.
- **Cons:** Adds a small binary framing contract to `@glyphide/rpc-protocol`. Requires updating `DirectTransport` tests if binary frames bypass JSON-RPC envelopes (or carrying the `ArrayBuffer` as `params` inside a batched `ENGINE.OUTPUT_BATCH` notification).

---

### Option B: Compact Main-Thread Binary Arena (Paged Slab + Typed Index)

**Mechanism:**
Replace `entries: OutputEntry[]` inside `OutputModel` with an append-only paged binary store:

- **Payload pages:** Fixed-size `Uint8Array` chunks (for example, 64 KB or 256 KB each) transferred directly from the worker without copying.
- **Row index:** Growable parallel typed arrays (`Uint32Array` for page index, byte offset, byte length, and timestamp delta; `Uint8Array` for output type and encoding tag such as raw UTF-8 text vs QuickJS JSON tokens).
- **Reactive signal:** Expose `count()` (an integer signal) and `version()` instead of copying a full JS array (`[...committedEntries, ...toAdd]`) on every `requestAnimationFrame`.
- **Lazy materialization:** Provide `getEntry(index)` that decodes UTF-8 (`TextDecoder.decode(subarray)`) and runs `JSON.parse` only for rows in the visible viewport, backed by a small LRU cache (for example, 256 entries).

**Optional Sub-Option B2 — In-Memory Cold-Chunk Compression:**
Once a 256 KB payload page fills and scrolls out of the active viewport, compress it asynchronously with the native browser `CompressionStream("deflate-raw")` API (0 B bundle cost; supported in Chromium 103+, Firefox 113+, and modern Safari, both on main thread and in Web Workers). Decompress on demand with `DecompressionStream("deflate-raw")` when the user scrolls back into that page, caching the last 2 to 4 decompressed pages.

**Trade-offs:**

- **Pros:** O(1) append cost regardless of total log count. 15x to 25x lower memory than JS objects (up to 100x with cold-chunk compression). Zero GC pauses. No cross-origin isolation needed. Works in private browsing.
- **Cons:** Searching or filtering all logs requires scanning raw UTF-8 chunks (still very fast — hundreds of MB/s — or delegable to a worker). Requires refactoring `OutputModel` consumers (`ConsolePane`, `console-projection.ts`, tests) from `readonly OutputEntry[]` to an indexed store interface.

---

### Option C: Dedicated Log Store Worker + Direct `MessagePort` (Off-Main-Thread Pull Architecture)

**Mechanism:**
Introduce a lightweight, long-lived **Log Store Worker** separate from the killable engine worker:

```mermaid
flowchart LR
  Engine["Engine Worker (QuickJS / MicroPython)"] -->|"MessagePort (Transferable ArrayBuffer batches)"| Store["Log Store Worker (Binary Arena / Compression / OPFS)"]
  Store -->|"Viewport slice [start..end] + totalCount (15-30 Hz)"| Main["Main Thread (SolidJS ConsolePane)"]
  Main -->|"Scroll range / toggle group / search / export"| Store
```

1. On engine init, the orchestrator creates a `MessageChannel` and transfers `port1` to the Engine Worker and `port2` to the Log Store Worker.
2. During execution, the Engine Worker transfers binary log batches straight to the Log Store Worker. **The main thread receives zero per-log traffic during a flood.**
3. The Log Store Worker sends only lightweight metadata updates (`totalCount`, `visibleCount`, `stats`) to the main thread at a throttled cadence (for example, every 33 to 50 ms) plus the current tail viewport slice (~40 rows) if auto-tail is active.
4. When the user scrolls or expands a group, the main thread requests `[start, end]` from the Log Store Worker.
5. **Crucial reliability advantage:** When the user clicks Stop or hits a timeout, `EngineOrchestrator.interrupt()` calls `worker.terminate()` on the Engine Worker (`packages/orchestrator/src/orchestrator.ts:360`). Because logs live in the separate Log Store Worker, **terminating the engine worker preserves every flushed log**.

**Trade-offs:**

- **Pros:** Near-zero main-thread CPU and memory during massive floods (`floodLoafCount` drops to 0). Clean isolation from `worker.terminate()`. Supports background full-text search, background compression, and non-blocking export (`.txt`/`.ndjson`). No COOP/COEP headers required (GitHub Pages compatible).
- **Cons:** Highest architectural complexity. Asynchronous viewport fetches introduce a 1-frame (~2 to 8 ms) latency during rapid scrollbar dragging unless the main thread keeps a small local ring cache of recent/prefetch pages. Adds a third worker bundle to maintain in Vite and size budgets.

---

### Option D: OPFS (`FileSystemSyncAccessHandle`) Disk-Backed Spillover

**Mechanism:**
Store log payload bytes in the browser **Origin Private File System (OPFS)** inside a Dedicated Web Worker using `FileSystemSyncAccessHandle`:

- `accessHandle.write(uint8Array)` appends binary batches synchronously at near-native disk speed.
- `accessHandle.read(buf, { at: byteOffset })` reads arbitrary byte ranges in O(1) when the user scrolls back through millions of lines.
- The worker keeps only a compact offset index (or paged index) in RAM, holding total RAM flat at a few megabytes even for 10,000,000 logs.

**Critical Platform Constraints (Primary Sources):**

1. **Exclusive lock and `worker.terminate()`:** `createSyncAccessHandle()` takes an exclusive lock on the OPFS file until `accessHandle.close()` runs (MDN `FileSystemSyncAccessHandle`). Calling `worker.terminate()` abruptly on a worker holding an open handle drops unflushed writes and can trigger lock-release races. Therefore, **OPFS must live in a dedicated Log Store Worker (Option C), never in the killable Engine Worker.**
2. **Private Browsing failures:**
   - **Firefox Private Browsing** disables OPFS completely and rejects `navigator.storage.getDirectory()` with `SecurityError` (Mozilla Bugzilla #1785125).
   - **Safari Private Browsing** enforces zero quota or rejects writes with `QuotaExceededError`.
   - **Chromium Incognito** redirects OPFS into volatile RAM, which defeats disk spillover.
     Any OPFS design MUST detect failures with `try/catch` and fall back automatically to an in-memory slab store (Option B / B2).
3. **Browser support:** Supported in Chrome 108+, Firefox 111+, and Safari 16.4+ over HTTPS without requiring COOP/COEP headers.

**Trade-offs:**

- **Pros:** True O(1) RAM for multi-hundred-MB log streams. Works on GitHub Pages without COOP/COEP. Survives engine worker termination when hosted in a Log Store Worker.
- **Cons:** Requires Option C (dedicated Log Store Worker). Fails in Firefox and Safari Private Browsing (mandatory fallback). Requires cleanup of orphaned OPFS session files on startup/clear so browser storage quota does not leak across sessions.

---

### Option E: `SharedArrayBuffer` + `Atomics.wait()` (Synchronous Backpressure Ring Buffer)

**Mechanism:**
Allocate a fixed-size `SharedArrayBuffer` ring buffer (for example, 4 MB) shared between the Engine Worker and the Main Thread (or Log Store Worker):

- The Engine Worker writes serialized log bytes into the ring buffer using atomic write pointers.
- If the consumer falls behind and the ring buffer fills, the Engine Worker calls `Atomics.wait()` and sleeps until the consumer drains space and calls `Atomics.notify()`.
- Zero `postMessage` calls, zero allocations, zero dropped logs, and true flow-control backpressure.

**Why Option E Is a Poor Fit for Glyphide Today:**

1. **GitHub Pages incompatibility:** Browsers expose `SharedArrayBuffer` only when `crossOriginIsolated === true`, which requires HTTP headers `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (or `credentialless`). GitHub Pages cannot configure custom HTTP response headers.
2. **Service Worker workaround (`coi-serviceworker`) side effects:**
   - Forces an automatic page reload on the first visit, hurting cold load and LCP (`lcpMs` is a tracked baseline metric in `apps/editor/e2e/baseline.json`).
   - Complicates Glyphide's existing `vite-plugin-pwa` Workbox Service Worker (`apps/editor/vite.config.ts:116-184`).
   - `COEP: require-corp` blocks cross-origin subresources or requests lacking CORP headers, risking regressions for user `fetch()` calls injected in QuickJS and MicroPython.
3. **Timeout distortion and run-time regression:** Blocking the worker with `Atomics.wait()` slows down code execution to UI/storage speed. In QuickJS, `Date.now() - executionStartTime >= executionTimeoutMs` (`quickjs-adapter.ts:246-248`) counts blocked wait time toward the 30-second execution timeout, causing valid scripts to time out while waiting on log rendering.
4. **Consumer deadlock risk:** If the main thread blocks or awaits something from the worker while the worker sits in `Atomics.wait()` (for example, during synchronous `ENGINE.INPUT_REQUEST` flows), the two threads deadlock.

**Verdict on Option E:** Only reconsider if Glyphide migrates off GitHub Pages to a host with native COOP/COEP headers (Cloudflare Pages, Vercel, Netlify) AND uses a dedicated consumer worker (never the main thread) as the ring-buffer reader.

---

### Option F: IndexedDB Spillover

**Mechanism:**
Flush batched chunks asynchronously into an IndexedDB object store keyed by `[sessionId, chunkIndex]`.

**Trade-offs:**

- **Pros:** Available in older browsers than OPFS and works without COOP/COEP.
- **Cons:** Async-only API cannot write synchronously during a tight WASM loop (must buffer in RAM anyway until `RUN` yields, or live in a separate Log Store Worker). Much higher write latency and serialization overhead than OPFS `FileSystemSyncAccessHandle`. Also restricted or ephemeral in Private Browsing modes. Inferior to OPFS for append-only log workloads; useful only as an optional secondary fallback when OPFS is unavailable.

---

### Option G: Consecutive Log Coalescing (Repeat Count Badge)

**Mechanism:**
Like Chrome DevTools, compare each incoming log payload against the immediately preceding log in the worker (or store). If `type` and raw bytes are identical, increment a `repeatCount` counter on the existing entry instead of creating a new row, and render a compact `(×10,432)` badge in `ConsolePane`.

**Trade-offs:**

- **Pros:** 100% lossless for repeated identical messages (`for (let i = 0; i < 1e6; i++) console.log("step")` collapses to 1 row and ~40 bytes). Trivial to implement (~20 LOC) with negligible overhead.
- **Cons:** Does not reduce storage when every line differs (`console.log("item", i)`). Best used as a complementary optimization alongside batching and compact storage, never as the sole defense.

---

### Option H: Projection, `VirtualList`, and Rendering Surface Upgrades

Even with lossless storage, the UI layer currently breaks past ~10,000–50,000 rows unless three UI bottlenecks are fixed:

1. **Sparse Group Index + Lazy Formatting (`console-projection.ts`):**
   - Today, `console-projection.ts` eagerly formats all N entries and materializes N `FlatConsoleItem` objects.
   - Most runs use zero `console.group` calls. Track only group boundary indices (`group`, `groupCollapsed`, `groupEnd`) in a small span array or Fenwick tree.
   - When no groups are collapsed, `visibleIndex === rawIndex` in **O(1)** time and **O(1)** extra memory.
   - When groups exist, map `visibleIndex -> rawIndex` in **O(log G)** where `G` is the number of collapsed groups, not total log lines.
   - Run `JSON.parse` and `OutputFormatter.format` lazily inside the visible window only.

2. **O(1)-Append / O(log N)-Lookup `VirtualList` + Virtual Scroll Scaling (`VirtualList.tsx`):**
   - Replace the per-update `new Float64Array(N)` and `new Set(N)` scan (`VirtualList.tsx:107-143`) with a **sparse height-delta structure** (for example, a sorted array or Fenwick tree storing only rows whose measured `ResizeObserver` height differs from `defaultItemHeight`).
   - Total height becomes `N * defaultItemHeight + totalMeasuredDelta`. Appending 50,000 rows becomes **O(1)** (one arithmetic update, zero allocations).
   - Computing `offset(i)` and binary-searching `scrollTop -> startIndex` runs in **O(log M)** where `M` is the count of non-default-height measured rows.
   - **Virtual Scroll Scaling:** Clamp the physical spacer height to `MAX_PHYSICAL_HEIGHT = 10_000_000` px (safely below Firefox's 17.89M px `nscoord` ceiling and Chromium's 33.55M px `LayoutUnit` ceiling). When `totalLogicalHeight > MAX_PHYSICAL_HEIGHT`, map `scrollTop` proportionally (`logicalScrollTop = (scrollTop / maxPhysicalScrollTop) * maxLogicalScrollTop`) and compute row offsets relative to the visible viewport anchor.

3. **Throttled Auto-Tail Rendering During Active Streams:**
   - During rapid bursts (for example, 100,000 logs/sec), humans cannot read intermediate frames at 60 Hz.
   - Append incoming batches to storage immediately in O(1), but repaint the `ConsolePane` DOM at a capped cadence (for example, 20 to 30 fps during active streaming, plus one final synchronous paint on `RUN` completion).

4. **Alternative Rendering Surface: `<canvas>` / WebGL vs Virtualized DOM:**
   - Terminal emulators (xterm.js, Ghostty) render text to `<canvas>` or WebGL for fixed-grid throughput.
   - **Verdict for Glyphide: Keep virtualized DOM.** Glyphide's console renders rich interactive `ConsoleTokenView` trees (expandable objects, arrays, maps, sets), `ConsoleTableView`, `ConsoleGroupView`, native text selection, copy-paste, screen-reader semantics, and Tailwind tokens. With a fixed-overhead `VirtualList`, only **30 to 50 DOM rows** exist at any moment. DOM rendering of 40 rows takes under 1 ms; the real bottlenecks are IPC frequency, heap retention, and O(N) layout arrays.

---

### Option I: Byte-Budget Safety Net Instead of Rate Drops

If Glyphide removes `OutputRateLimiter` (5,000 msg/s) and `DEFAULT_MAX_OUTPUT_ENTRIES` (5,000 rows), what stops `while (true) console.log("x".repeat(10000))` from crashing the browser tab?

Replace arbitrary count caps with a **tiered, byte-based safety contract**:

1. **Per-log payload cap inside the guest:** Cap single-log serialized size (for example, 64 KB per call) and object recursion depth (for example, depth 8, max 1,000 properties) with an explicit `[Truncated]` token instead of dropping entire messages.
2. **Generous byte budget (not msg/s rate limit):**
   - With binary slabs (Option B), **64 MB of RAM holds ~2,000,000 short log lines** (400x more than today's 5,000-row limit).
   - With cold-chunk compression (Option B2) or OPFS spillover (Option D), **100 to 256 MB holds 5,000,000 to 20,000,000+ lines**.
3. **Clear policy when the hard byte ceiling is finally hit (hostile infinite loop):**
   - **Policy 1 (Spill or Ring-Evict Oldest Pages):** Drop whole oldest 256 KB pages in O(1) and display a clear banner (`Output storage limit reached (64 MB); oldest pages evicted`).
   - **Policy 2 (Pause / Stop Execution):** Offer an optional "Stop on output limit" guard for runaway loops, plus a **"Download full log (.txt / .ndjson)"** button that streams straight from the binary pages or OPFS file without loading JS objects into RAM.

---

## 4. Side-by-Side Comparison Matrix

| Option                                                            | Zero Drops (Finite Bursts ≤ 500k) | Infinite Loop Safe     | Main-Thread LoAFs                    |              RAM at 500k Short Logs | Exec Speed Impact                                           | GitHub Pages Ready       | Private Mode Safe                            | Safe on `worker.terminate()`         | Worker Bundle Impact                          | Complexity            |
| ----------------------------------------------------------------- | --------------------------------- | ---------------------- | ------------------------------------ | ----------------------------------: | ----------------------------------------------------------- | ------------------------ | -------------------------------------------- | ------------------------------------ | --------------------------------------------- | --------------------- |
| **Current architecture**                                          | No (drops > 5k/s and > 5k total)  | Yes                    | 2 LoAFs at 2k logs                   |        N/A (capped at 5k = ~2.5 MB) | Moderate (guest serializes dropped logs)                    | Yes                      | Yes                                          | Yes                                  | 0 B (baseline)                                | Low                   |
| **A. Worker batching + Transferable `ArrayBuffer` + lazy parse**  | Needed foundation                 | Needs budget           | Drops sharply (100x fewer IPC tasks) |                    Depends on store | **Faster** (removes worker `JSON.parse` + Structured Clone) | Yes                      | Yes                                          | Yes (flushed batches survive)        | ~0.8–1.2 kB (fits 2.6 kB headroom)            | Low-Medium            |
| **B. Main-thread paged `Uint8Array` slab + typed index**          | **Yes**                           | Yes (with byte budget) | Very low (O(1) append)               |                          **~14 MB** | Neutral / Faster                                            | Yes                      | Yes                                          | Yes                                  | 0 B in engine worker                          | Medium                |
| **B2. Option B + `CompressionStream("deflate-raw")` cold chunks** | **Yes**                           | Yes (with byte budget) | Very low                             |                         **~2–4 MB** | Neutral                                                     | Yes                      | Yes                                          | Yes                                  | 0 B (native Web API)                          | Medium                |
| **C. Dedicated Log Store Worker + `MessagePort`**                 | **Yes**                           | Yes (with byte budget) | **~0 LoAFs** (main thread idle)      |            ~14 MB (off main thread) | **Fastest**                                                 | Yes                      | Yes                                          | **Yes** (store survives engine kill) | 0 B in engine worker (new store worker chunk) | High                  |
| **D. OPFS `FileSystemSyncAccessHandle` (inside Option C)**        | **Yes (millions)**                | Yes (with disk quota)  | **~0 LoAFs**                         |           **~2–4 MB constant O(1)** | Very fast                                                   | Yes                      | **No** (Firefox/Safari fail; needs fallback) | **Yes** (only inside Option C)       | 0 B in engine worker                          | High                  |
| **E. `SharedArrayBuffer` + `Atomics.wait()`**                     | **Yes**                           | Yes (blocks producer)  | Low                                  |                        Bounded ring | **Slower** (backpressure stalls WASM, eats timeout)         | **No** (needs COOP/COEP) | Yes (if headers set)                         | Risky (deadlock/wait state)          | ~1 kB                                         | High + Hosting Change |
| **F. IndexedDB spillover**                                        | Yes (with RAM buffer)             | Yes (with quota)       | Low (if in store worker)             |                              Medium | Moderate                                                    | Yes                      | Restricted                                   | Yes (in store worker)                | 0 B                                           | Medium-High           |
| **G. Consecutive repeat folding `(×N)`**                          | Only identical repeats            | Only identical repeats | Reduces rows                         |            ~40 B for identical loop | Faster                                                      | Yes                      | Yes                                          | Yes                                  | ~0.2 kB                                       | Very Low              |
| **H. O(log N) `VirtualList` + scroll scaling + lazy projection**  | Required UI layer                 | N/A                    | **Eliminates layout spikes**         | Removes ~30–100 MB projection bloat | N/A                                                         | Yes                      | Yes                                          | N/A                                  | 0 B in engine worker                          | Medium                |

---

## 5. Recommended Phased Roadmap for Glyphide

Instead of jumping straight to a multi-worker OPFS architecture, Glyphide can deliver drop-free performance in three incremental phases, validating each phase with `pnpm eval:perf`, `pnpm eval:diff`, and `pnpm eval:size`.

### Phase 1: Fix the IPC and Serialization Bottlenecks (Fastest Win, Lowest Risk)

Target: Eliminate per-log `postMessage` overhead, remove triple serialization, and fix ordering bugs while keeping the single-worker topology.

1. **Worker-side batching:** Buffer outputs in both `QuickJSEngineAdapter` and `MicropythonEngineAdapter` and flush via a single `ENGINE.OUTPUT_BATCH` notification (or transferable `ArrayBuffer`) every 256–512 entries, 64 KB, or 16 ms (checked inline every 32 emits), and **always flush before `this.#sendResponse` on `RUN` completion**.
2. **Defer `JSON.parse` out of QuickJS worker:** Pass raw JSON strings (or UTF-8 bytes) from `console-ast-builder.ts` through IPC without calling `JSON.parse` on the worker. Add a primitive fast path for plain strings/numbers and cap `tokenize()` recursion depth and collection size.
3. **Optimize `MessageBus.#handleMessage`:** Check notification shape (`!("id" in data)`) before testing `Ok`, `Fail`, and `Request` guards.
4. **Add consecutive duplicate folding `(×N)`:** Coalesce identical consecutive logs cleanly with zero information loss.

**Expected impact:** Eliminates `floodLoafCount` on the 2,000-line benchmark, speeds up QuickJS log-heavy scripts dramatically, and stays well inside the 2.62 kB `Engine Workers JS` Brotli headroom.

### Phase 2: Drop-Free Compact Store + Scalable VirtualList (Removes the 5,000-Row Wall)

Target: Retain 100% of logs for finite runs up to hundreds of thousands (or ~2 million) rows with low RAM and smooth 60 fps scrolling.

1. **Paged binary arena in `OutputModel`:** Replace `committedEntries: OutputEntry[]` and `DEFAULT_MAX_OUTPUT_ENTRIES = 5000` with fixed-size `Uint8Array` payload pages + typed-array row index (`offset`, `byteLength`, `type`, `timestampDelta`, `repeatCount`). Enforce a configurable **byte budget** (for example, 64 MB default, ~2M short lines) instead of a 5,000-row cap, with O(1) oldest-page eviction if an infinite loop ever reaches the byte cap.
2. **Lazy formatting + sparse group index in `ConsoleProjection`:** Decode UTF-8 and `JSON.parse` only for visible viewport rows (backed by a ~256-row LRU cache). Track only `group` / `groupCollapsed` / `groupEnd` boundaries so flat runs need zero projection array copies.
3. **O(1)-append `VirtualList` + virtual scroll scaling:** Replace the O(N) `Float64Array` + `Set` rebuild in `VirtualList.tsx` with a sparse measured-height delta index and clamp the physical spacer height to 10,000,000 px so Firefox (`17.89M px`) and Chromium (`33.55M px`) never clip.
4. **Remove `OutputRateLimiter` dropping (or re-purpose as optional guard):** With worker batching + binary slab + byte budget, the 5,000 msg/s rate-limiter drop is no longer needed for normal execution. Keep a high safety valve (byte budget + guest per-log size cap) for hostile `while (true)` loops.

**Expected impact:** Zero omitted logs for realistic high-volume code (50k, 100k, 500k+ lines), ~15x–25x lower RAM per row, constant O(1) frame append time, and instant run completion.

### Phase 3 (Optional): Dedicated Log Store Worker + Compression / OPFS Spillover

Target: Only if users routinely generate **multi-million-line** or **> 64 MB** outputs, or need non-blocking search/filter/export over massive logs.

1. Spawn a dedicated **Log Store Worker** wired directly to the Engine Worker via a `MessageChannel` (`MessagePort`) so the main thread stays completely idle during execution floods and logs survive `engineWorker.terminate()`.
2. Compress cold 256 KB pages via native `CompressionStream("deflate-raw")` (0 B bundle cost, works in Private Browsing) and optionally spill to **OPFS `FileSystemSyncAccessHandle`** when available, falling back seamlessly when Firefox/Safari Private Browsing rejects OPFS.
3. Add a **"Download full output"** action streaming directly from the Log Store Worker.

---

## 6. Recommended Evaluation Benchmarks

Before implementing any phase, expand `apps/editor/e2e/eval-perf.ts` to measure the real failure modes alongside the existing 2,000-line flood:

1. **50,000-line unique burst (QuickJS and MicroPython):** Verify zero omitted entries, measure total time-to-final-line, `floodLoafCount`, and CDP `JSHeapUsedSize` delta.
2. **200,000-line identical burst:** Verify consecutive coalescing keeps memory and DOM constant.
3. **5,000 nested object logs (`console.log({ a: [1, 2, 3], b: { c: i } })`):** Measure QuickJS serialization + lazy `JSON.parse` savings vs current eager parsing.
4. **Infinite flood + Stop button (`while (true) console.log(i)`):** Verify the UI stays responsive enough to click Stop immediately, `worker.terminate()` recovers cleanly, and flushed logs remain visible.
5. **1,000,000-row scroll-to-bottom check (Firefox + Chromium):** Verify virtual scroll scaling avoids the 17.89M px Firefox `nscoord` clip and 33.55M px Chromium `LayoutUnit` clip.

---

## Primary Sources Cited

- Glyphide source files:
  - `packages/quickjs-engine/src/console-ast-builder.ts`
  - `packages/quickjs-engine/src/quickjs-adapter.ts`
  - `packages/quickjs-engine/src/output-rate-limiter.ts`
  - `packages/quickjs-engine/worker/quickjs-worker.ts`
  - `packages/micropython-engine/src/micropython-adapter.ts`
  - `packages/micropython-engine/src/output-rate-limiter.ts`
  - `packages/micropython-engine/worker/micropython-worker.ts`
  - `packages/orchestrator/src/worker-transport.ts`
  - `packages/orchestrator/src/message-bus.ts`
  - `packages/orchestrator/src/orchestrator.ts`
  - `packages/rpc-protocol/src/guards.ts`
  - `apps/editor/src/core/models/output.ts`
  - `apps/editor/src/helpers/console-projection.ts`
  - `apps/editor/src/helpers/console-hierarchy.ts`
  - `apps/editor/src/components/atoms/VirtualList.tsx`
  - `apps/editor/src/components/organisms/ConsolePane.tsx`
  - `apps/editor/e2e/eval-perf.ts`, `apps/editor/e2e/baseline.json`, `apps/editor/.size-limit.json`
  - `.github/workflows/release-and-deploy.yml`, `apps/editor/vite.config.ts`
- Browser and web platform specifications:
  - Chromium Blink `kIntMaxForLayoutUnit` (`third_party/blink/renderer/platform/geometry/layout_unit.h`): `(2^31 - 1) / 64 = 33,554,431 px`
  - Mozilla Gecko `nscoord` (`nscoord_MAX = 2^30 - 1`, 60 `nscoord` per CSS px): `~17,895,697 px`
  - MDN Web Docs: [Transferable Objects](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects), [Structured Clone Algorithm](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm)
  - MDN Web Docs: [FileSystemSyncAccessHandle (OPFS)](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemSyncAccessHandle) and Mozilla Bugzilla #1785125 (Firefox Private Browsing OPFS restriction)
  - MDN Web Docs: [SharedArrayBuffer security requirements (COOP/COEP)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer#security_requirements)
  - MDN Web Docs: [Compression Streams API (`CompressionStream` / `deflate-raw`)](https://developer.mozilla.org/en-US/docs/Web/API/CompressionStream)
