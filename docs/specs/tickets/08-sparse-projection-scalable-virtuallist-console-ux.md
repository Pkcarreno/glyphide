# 08: Sparse Group Projection, Scalable VirtualList, ConsolePane UX, and Stress Evals

**What to build:**
Upgrade `console-projection.ts`, `VirtualList.tsx`, and `ConsolePane.tsx` to scale to millions of rows without O(N) layout rebuilds or CSS height clipping. Add high-volume stress benchmarks to `apps/editor/e2e/eval-perf.ts` and refresh the versioned baseline.

**Blocked by:**

- 06: Worker Output Batching, QuickJS Compact Encoding, and `maxOutputMemory` (#339)
- 07: Paged Binary Output Arena, Cold-Page Compression, and Byte-Budget Eviction (#340)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/341

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/337

**Status:** completed (https://github.com/Pkcarreno/glyphide/pull/346)

- [x] Replace eager formatting in `apps/editor/src/helpers/console-projection.ts` with a sparse group-boundary index (O(1) flat identity mapping, O(log G) with groups). Add lazy visible-row formatting backed by a 256-row LRU cache.
- [x] Update `apps/editor/src/components/atoms/VirtualList.tsx` to support indexed access (`count`, `getItem`, `getKey`) and a sparse measured-height delta index (O(1) append, O(log M) search). Clamp physical spacer height to `<= 10,000,000 px` with virtual scroll scaling.
- [x] Add optional sticky `autoTail` to `VirtualList.tsx` (enabled in `ConsolePane.tsx`). Follow new logs at the bottom, pause on upward scroll, and resume at the bottom.
- [x] Render `(×N)` repeat badges for folded rows (`repeatCount > 1`) and a fixed `24 px` placeholder while a cold page decodes. Show `(X omitted)` only on eviction, with a tooltip showing line count and memory usage (`lines · used MB / max MB`).
- [x] Cover sparse groups, virtual scroll scaling above `10,000,000 px` (reaching row #2,000,000), sticky auto-tail pause/resume, `(×N)` badges, and `24 px` cold-page placeholders in unit and component tests.
- [x] Add high-volume stress scenarios to `apps/editor/e2e/eval-perf.ts` (50,000-line unique burst with 0 omitted entries, 5,000 nested object logs, and sustained `fibonacci`-style burst + Stop interrupt recovery).
- [x] Verify `pnpm eval:perf`, `pnpm eval:diff`, and `pnpm eval:size` show zero runtime errors and reduced `floodLoafCount`, refresh `apps/editor/e2e/baseline.json`, and adjust `Engine Workers JS` in `.size-limit.json` only if needed.
- [x] `pnpm typecheck`, `pnpm test`, `pnpm lint`, and `pnpm test:e2e` pass cleanly.
