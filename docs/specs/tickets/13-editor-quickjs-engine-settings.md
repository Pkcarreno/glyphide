# 13: Expose QuickJS `Max Active Timers` and `Max Fetch Response (MB)` in Editor Engine Settings

**What to build:**
Expose `Max Active Timers` (`maxTimers`) and `Max Fetch Response (MB)` (`maxFetchResponseBytes`) exclusively for the QuickJS engine inside `apps/editor`, matching the existing `Execution Timeout (s)` and `Max Output Memory (MB)` UX in `EngineSettingsModal`. Update `EngineModel` so confirmed numeric values returned from `ENGINE.INIT` round-trip cleanly and reset to defaults on page refresh.

**Blocked by:**

- 09: QuickJS Await-Until-Idle Lifecycle, Timers, and Uncaught Async Errors (#349)
- 11: QuickJS Hardened `fetch` Host Bridge, `Headers`, `Response`, `AbortController`, and Network Policy (#351)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/353

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/348

**Status:** completed (https://github.com/Pkcarreno/glyphide/pull/359)

- [x] Add `maxTimers` (`1024`) and `maxFetchResponseBytes` (`4 * 1024 * 1024`) to QuickJS `defaultInitParams` in the editor engine registry.
- [x] Add editable compact-number descriptors on QuickJS for `Max Active Timers` (`min: 16`, `max: 4096`, `step: 64`) and `Max Fetch Response (MB)` (`min: 1`, `max: 64`, `step: 1`, with MB-to-bytes `toView` and `toModel` conversion).
- [x] Keep MicroPython and Mock engine definitions free of `maxTimers` and `maxFetchResponseBytes`.
- [x] Preserve confirmed `maxTimers` and `maxFetchResponseBytes` values from `ENGINE.INIT` results inside `EngineModel`, applying edits across re-initialization and resetting on page refresh.
- [x] Add editor unit tests across the engine registry, engine model, and Engine Settings modal covering QuickJS-only descriptors, unit conversions, and configuration round-trips.
- [x] `pnpm typecheck`, `pnpm test`, and `pnpm lint` pass with zero regressions.
