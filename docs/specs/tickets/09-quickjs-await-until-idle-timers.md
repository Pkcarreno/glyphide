# 09: QuickJS Await-Until-Idle Lifecycle, Timers, and Uncaught Async Errors

**What to build:**
Add `setTimeout`, `clearTimeout`, `setInterval`, `clearInterval`, and `queueMicrotask` to `@glyphide/quickjs-engine` under the await-until-idle model from ADR 0001. Keep `ENGINE.RUN` active until scheduled timers finish or one wall-clock deadline expires. Track every active timer and duplicated QuickJS callback handle by monotonic context generation so `Reset`, `dispose`, and timeout cleanup never abort WebAssembly or leak stale callbacks. Re-arm `setInterruptHandler` before every async callback, emit uncaught timer errors and unhandled promise rejections as console `error` entries while other timers keep running, and validate and echo `maxTimers` during `INIT`.

**Blocked by:** None (can start immediately).

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/349

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/348

**Status:** completed (https://github.com/Pkcarreno/glyphide/pull/355)

- [x] Expose `setTimeout`, `clearTimeout`, `setInterval`, `clearInterval`, and `queueMicrotask` globally after both `INIT` and `Reset`.
- [x] Share one positive integer ID counter starting at 1 between timeouts and intervals, forward extra arguments (`...args`), normalize negative or non-finite delays to `0`, and clamp `setInterval` and nested `setTimeout` chains deeper than 5 levels to at least `4` ms.
- [x] Reject string or non-function timer and microtask callbacks with `TypeError` to preserve the no-`eval` sandbox boundary.
- [x] Enforce `maxTimers` (default `1024`, validated as integer `1` to `10,000` during `INIT` and echoed in the `INIT` result) and throw `RangeError` when exceeded.
- [x] Keep `ENGINE.RUN` pending while active timers remain, and resolve right away when microtasks drain and no active async handles remain (including `new Promise(() => {})`).
- [x] Enforce one unified wall-clock deadline across sync code, wait time, and every async callback (re-arming `setInterruptHandler`), canceling pending timers and rejecting `ENGINE.RUN` cleanly on timeout without destroying the runtime.
- [x] Reject `ENGINE.RUN` immediately on synchronous top-level throws and cancel any timers scheduled earlier in that script.
- [x] Emit uncaught timer errors, `queueMicrotask` throws, and unhandled promise rejections as console `error` entries while unrelated timers keep running.
- [x] Advance the context generation on `Reset` and `dispose`, cancel host timers, reject any awaiting `ENGINE.RUN` on `Reset`, and dispose all QuickJS callback handles before freeing the context or runtime.
- [x] Delete all internal Host Bridge bindings from `globalThis` before guest code runs.
- [x] Verify behavior through adapter unit tests, orchestrator integration tests (timers, `Interrupt`, `Reset`), and a Playwright E2E test (`setTimeout` output + Stop button interrupting `setInterval`).
- [x] `pnpm typecheck`, `pnpm test`, and `pnpm lint` pass with zero regressions.
