# 07: Paged Binary Output Arena, Cold-Page Compression, and Byte-Budget Eviction

**What to build:**
Replace the 5,000-row JS object array (`OutputEntry[]`) in `apps/editor/src/core/models/output.ts` with an append-only 256 KB paged binary arena and typed-array row metadata index. Add consecutive duplicate folding `(×N)`, asynchronous `CompressionStream("deflate-raw")` compression on cold pages with an 8-page (~2 MB) hot LRU cache and `loading` sentinel, O(1) oldest-page ring eviction governed by `maxOutputMemory`, and direct `onOutputBatch` wiring in `EngineModel`.

**Blocked by:**

- 05: Binary Output Batch Protocol Codec and Transferable Orchestrator (#338)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/340

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/337

**Status:** completed (https://github.com/Pkcarreno/glyphide/pull/345)

- [x] Store payloads in fixed `256 KB` `Uint8Array` pages (with oversized pages for single logs > 256 KB) and parallel growable typed arrays (`pageId`, `byteOffset`, `byteLength`, `typeCode`, `encoding`, `timestamp`, `repeatCount`, monotonic `rowId`).
- [x] Implement `appendBatch(batch)` in O(batch size) and `appendEntry(type, data)` into the same arena, coalescing reactive `version`/`rowCount` updates via `requestAnimationFrame`.
- [x] Fold consecutive identical non-group logs in O(1) by incrementing `repeatCount` without allocating payload bytes; never fold `group`, `groupCollapsed`, or `groupEnd`.
- [x] Compress sealed pages leaving the 8-page (~2 MB) hot LRU asynchronously via native `CompressionStream("deflate-raw")` (staying uncompressed when `CompressionStream` is unavailable).
- [x] Return a synchronous `{ status: "loading", id }` sentinel when reading a compressed cold page, triggering one deduplicated `DecompressionStream("deflate-raw")` decode and bumping `pageReadyVersion` when ready.
- [x] Enforce `maxOutputMemory` (default `64 MB`, counting hot pages, compressed pages, and active metadata index) via `setMaxMemoryBytes(bytes)` with O(1) oldest-page ring eviction and updated `OutputStats` (`evictedEntries`, `retainedEntries`, `usedBytes`, `maxMemoryBytes`).
- [x] Wire `onOutputBatch: deps.output.appendBatch` in `apps/editor/src/core/models/engine.ts` and sync confirmed `maxOutputMemory` from resolved `initParams` into `deps.output.setMaxMemoryBytes`.
- [x] Cover batch ingestion, `(×N)` folding with group exclusion, cold compression + LRU decompression + loading sentinel, and O(1) ring eviction (including dynamic budget shrinking) in `output.test.ts` and `engine.test.ts`.
- [x] `pnpm typecheck`, `pnpm test`, and `pnpm lint` pass with zero regressions.
