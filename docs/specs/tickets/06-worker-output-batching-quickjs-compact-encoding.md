# 06: Worker Output Batching, QuickJS Compact Encoding, and `maxOutputMemory`

**What to build:**
Remove `OutputRateLimiter` (5,000 msg/s rate drops) and `maxOutputRate` from QuickJS, MicroPython, `@glyphide/rpc-protocol`, and the editor engine registry. Replace per-log `postMessage` calls with inline `16 ms / 64 KB` transferable `ENGINE.OUTPUT_BATCH` flushing (always flushed before sending the `RUN` response). Add a compact binary primitive fast path, raw JSON collection passthrough (removing worker-side `JSON.parse`), and per-log truncation bounds to QuickJS, and expose `Max Output Memory (MB)` as a session-scoped parameter in `EngineSettingsModal`.

**Blocked by:**

- 05: Binary Output Batch Protocol Codec and Transferable Orchestrator (#338)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/339

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/337

**Status:** completed (https://github.com/Pkcarreno/glyphide/pull/344)

- [x] Remove `OutputRateLimiter` (`output-rate-limiter.ts` and `output-rate-limiter.spec.ts`) from `@glyphide/quickjs-engine` and `@glyphide/micropython-engine`, and remove `maxOutputRate` from `EngineInitParams` and engine configs.
- [x] Validate `maxOutputMemory` during `INIT` in both adapters (finite number `> 0` and `<= 1 GB`, default `64 MB`) and echo the confirmed value in the `INIT` result.
- [x] Forward transfer lists to `self.postMessage(envelope, transfer)` in `quickjs-worker.ts` and `micropython-worker.ts`.
- [x] Batch output records with `OutputBatchWriter` in both adapters, flushing inline every `64 KB` or `16 ms` (amortizing `performance.now()` checks every 32 emits) and flushing synchronously before sending `RUN` success or error responses.
- [x] Encode all-primitive console calls directly into `binaryPrimitiveTokens` in QuickJS (preserving 100% `ConsoleTokenView` styling without `JSON.stringify` or `JSON.parse`), pass nested collection JSON as `rawQuickJsJsonTokens` without worker-side `JSON.parse`, and enforce per-log caps (max depth `8`, max `1,000` properties/elements, max `64 KB` string with `[Truncated]`).
- [x] Batch MicroPython `stdout` and `stderr` records as `plainUtf8Text` using the same `16 ms / 64 KB` and pre-response flush rules.
- [x] Replace `maxOutputRate` with `maxOutputMemory` (`Max Output Memory (MB)`, `min: 16`, `max: 512`, `step: 16`, default `64 MB`, byte-to-MB `toView`/`toModel`) in `apps/editor/src/core/engine/registry.ts`, keeping session-only reset on page refresh in `EngineSettingsModal`.
- [x] Verify > 5,000-log burst retention, pre-response flush ordering, primitive visual fidelity, and per-log truncation caps in adapter, registry, and integration tests.
- [x] `pnpm typecheck`, `pnpm test`, and `pnpm lint` pass with zero regressions.
