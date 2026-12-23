---
status: accepted
---

# QuickJS Await-Until-Idle Execution Model

`ENGINE.RUN` in `@glyphide/quickjs-engine` stays active until all pending host async work settles (timers, intervals, and `fetch` requests) or the execution deadline expires.

## Context

Bare QuickJS runs synchronous JavaScript and drains microtasks on demand, but it provides no event loop or host Web APIs. Earlier versions resolved `ENGINE.RUN` immediately after `evalCode` and let `fetch` callbacks fire later. That model hid the Stop button during active async work, let auto-run call `Reset` mid-flight, and left async callbacks outside the execution timeout guard.

## Decision

Each `ENGINE.RUN` tracks active timers, intervals, and in-flight `fetch` calls under a monotonic context generation. `ENGINE.RUN` resolves only when the pending async count reaches zero. The adapter enforces one wall-clock deadline across synchronous code, async wait time, and every callback invocation by re-arming QuickJS `setInterruptHandler`.

Uncaught errors in timer callbacks and unhandled promise rejections emit `error` entries to the console while other scheduled work continues, matching browser Web Worker semantics. Synchronous top-level throws reject `ENGINE.RUN` immediately and cancel any async work scheduled during that run. `Reset` and `Terminate` advance the context generation, clear all host timers, abort active fetches, and dispose pending QuickJS handles before freeing the context or runtime.

## Considered Options

- **Fire-and-forget REPL execution**: Resolve `ENGINE.RUN` after synchronous evaluation and let timers or fetches stream in the background. Rejected because the UI cannot show accurate running state, `Stop` cannot cancel an active `setInterval`, and auto-run races with pending callbacks.
- **Fail-fast Node-style async errors**: Reject `ENGINE.RUN` and cancel remaining work on the first uncaught timer error or unhandled rejection. Rejected because browser playground users expect independent timers to keep firing after one callback throws.

## Consequences

- `ENGINE.RUN` holds `isRunning = true` while `setTimeout`, `setInterval`, or `fetch` work is active, so the user can interrupt infinite intervals with Stop.
- A run that exceeds `timeout` while waiting on async work cancels pending handles and rejects cleanly without terminating the Worker.
- Unresolved promises with no pending host handle (such as `new Promise(() => {})`) settle `ENGINE.RUN` immediately once microtasks drain.
- Timer string-code callbacks (`setTimeout("code", 0)`) throw `TypeError` to preserve the no-`eval` sandbox invariant.
