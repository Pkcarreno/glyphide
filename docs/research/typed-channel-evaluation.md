# Evaluation: `typed-channel` vs Glyphide Worker Messaging

## Executive Summary

**Verdict: Do not integrate `typed-channel` as a dependency.** Instead, adopt three TypeScript and API patterns from `typed-channel` directly into `@glyphide/rpc-protocol` and `@glyphide/orchestrator`.

This report compares `psd-coder/typed-channel` v0.11.0 against Glyphide's worker messaging architecture across the entire monorepo. Every claim cites primary sources:

- Article: [How to make postMessage type-safe in under 350 bytes](https://evilmartians.com/chronicles/how-to-make-postmessage-type-safe-in-under-350-bytes) (Evil Martians, 2026-10-28)
- Source code: [`psd-coder/typed-channel`](https://github.com/psd-coder/typed-channel) v0.11.0 (`src/types.ts`, `src/channel.ts`, `src/createTypedRpcChannel.ts`, `src/transports/postMessage.ts`, `.size-limit.ts`)
- Glyphide packages: `@glyphide/rpc-protocol`, `@glyphide/orchestrator`, `@glyphide/quickjs-engine`, `@glyphide/micropython-engine`, `@glyphide/mock-engine`, `@glyphide/integration-tests`, and `apps/editor`

---

## 1. Current Messaging Inventory in Glyphide

Glyphide does not use the browser `MessageChannel` or `MessagePort` API anywhere in the repository. All cross-thread communication uses `Worker.postMessage` / `Worker.onmessage` and `self.postMessage` / `self.onmessage`, wrapped behind a custom JSON-RPC 2.0 layer.

| Package / App                  | Files                                                                                                                    |         LOC | Role in Messaging                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ----------: | ------------------------------------------------------------------------------------------ |
| `@glyphide/rpc-protocol`       | `constants.ts`, `types.ts`, `guards.ts`                                                                                  |         302 | JSON-RPC 2.0 types, method names, error codes, runtime type guards                         |
| `@glyphide/orchestrator`       | `transport.ts`, `worker-transport.ts`, `direct-transport.ts`, `message-bus.ts`, `promise-registry.ts`, `orchestrator.ts` |         780 | Transport seam, bus validation, promise registry, timeouts, worker termination and respawn |
| `@glyphide/quickjs-engine`     | `worker/quickjs-worker.ts`, `src/quickjs-adapter.ts`, `src/output-rate-limiter.ts`                                       | 20 (worker) | Worker shim, manual `switch` routing, 5,000 msg/s output rate limiter                      |
| `@glyphide/micropython-engine` | `worker/micropython-worker.ts`, `src/micropython-adapter.ts`, `src/output-rate-limiter.ts`                               | 20 (worker) | Worker shim, manual `switch` routing, 5,000 msg/s output rate limiter                      |
| `@glyphide/mock-engine`        | `worker/mock-worker.ts`, `src/mock-adapter.ts`                                                                           | 37 (worker) | Worker shim, bidirectional RPC (`ENGINE.INPUT_REQUEST`) with its own `#pendingInputs` map  |
| `apps/editor`                  | `src/core/models/engine.ts`                                                                                              |    0 direct | Consumes `EngineOrchestrator` only. Uses a local `AbortController` and `raceWithAbort`     |

Total core messaging stack across protocol, orchestrator, and worker shims: **1,242 LOC** with zero external runtime dependencies.

---

## 2. Side-by-Side Comparison: Defenses and Architecture

| Dimension                                  | Glyphide (Current)                                                                                                                                                                                                                 | `typed-channel` v0.11.0                                                                                                                                                                                      |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Wire protocol**                          | Standard JSON-RPC 2.0 (`jsonrpc: "2.0"`, `id`, `method`, `params`, `result` / `error`)                                                                                                                                             | Proprietary (`{ type, payload }` and `{ rpc, id, type, payload? }`)                                                                                                                                          |
| **Compile-time method and payload typing** | Weak inside `MessageBus` (`method: string`, `params?: unknown`). Relies on manual casts (`as JsonRpcOkResponse<...>`, `params as { code?: string }`). Strong phantom typing only for `onOutput` via `InferEnginePayload<TFactory>` | Strong end-to-end. Mirrored `Inbound`/`Outbound` and `Handled`/`Called` type maps enforce every method name, parameter, and return value                                                                     |
| **Runtime wire validation**                | Strict (`guards.ts`, 158 LOC, 541 lines of unit tests, 486 lines of conformance tests). Checks `Object.hasOwn`, rejects prototype inheritance, rejects dual `result` + `error`, checks finite numeric IDs and integer error codes  | Minimal. `channel.ts:50-53` trusts the sender with zero schema checks. `isRpcMessage` checks only `typeof id === "string"`, `typeof type === "string"`, and four `rpc` strings                               |
| **Malformed response handling**            | Fail-fast. `message-bus.ts:108-127` turns malformed response envelopes with an `id` into synthetic `InvalidRequest` (`-32600`) rejections                                                                                          | Silent drop. Pending callers hang until `AbortSignal` fires                                                                                                                                                  |
| **Prototype-key safety**                   | Safe. Uses `Object.hasOwn` and explicit method switches                                                                                                                                                                            | Vulnerable to wire DoS. `channel.ts:32, 44` stores handlers on a plain `{}` object. Sending `{ type: "toString" }` resolves `Object.prototype.toString` and throws `TypeError: typeHandlers is not iterable` |
| **Request ID generation**                  | Deterministic monotonic integer (`#nextId` in `orchestrator.ts:123, 345`)                                                                                                                                                          | `Math.random().toString(36).slice(2)` (`createTypedRpcChannel.ts:186`). Non-deterministic with collision risk                                                                                                |
| **Error fidelity**                         | Structured `{ code: number, message: string, data?: unknown }` with standard `RpcErrorCode` values                                                                                                                                 | Only `{ name, message }` (`createTypedRpcChannel.ts:27-41`). Strips numeric error codes and structured `data`                                                                                                |
| **Unhandled request behavior**             | Adapters ignore or can return `MethodNotFound` (`-32601`)                                                                                                                                                                          | Silently returns (`createTypedRpcChannel.ts:122-124`). Caller hangs until signal abort                                                                                                                       |
| **Cancellation and WASM loops**            | Hard kill via `worker.terminate()`, automatic respawn (`#recoveryPromise`), and QuickJS `setInterruptHandler`                                                                                                                      | Cooperative `AbortSignal` sent as `{ rpc: "abort" }`. Cannot stop a blocked synchronous WASM thread                                                                                                          |
| **Subscription cleanup**                   | Single mutable `transport.onMessage` slot cleared on `terminate()`                                                                                                                                                                 | `on()` and `handle()` return `CleanupFunction` (`() => void`). `unlisten()` tears down listeners and aborts pending work                                                                                     |
| **Bidirectional RPC**                      | Asymmetric. Orchestrator uses `PromiseRegistry` while `MockEngineAdapter` duplicates a `#pendingInputs` map (`mock-adapter.ts:52, 300-331`)                                                                                        | Symmetric. Both sides expose `request()` and `handle()` on the same channel                                                                                                                                  |
| **Bundle footprint (brotli)**              | ~1 kB minified (zero deps)                                                                                                                                                                                                         | 271 B core, 86 B `postMessage` transport, 994 B `createTypedRpcChannel` (`.size-limit.ts`)                                                                                                                   |

---

## 3. Direct Answers to the Four Research Questions

### 3.1 Is `typed-channel` worth integrating?

**No.** Integrating `typed-channel` creates three regressions that conflict directly with Glyphide's architecture:

1. **Security and contract regression.** `@glyphide/rpc-protocol/AGENTS.md` requires runtime type guards for every wire message and forbids unsafe casts for decoding. `typed-channel` assumes a trusted peer (`src/channel.ts:50-53`), breaks JSON-RPC 2.0 conformance (`packages/integration-tests/src/protocol-conformance/protocol-conformance.spec.ts`), strips `RpcErrorCode` and `error.data`, and exposes a prototype-lookup crash in `handlersByMessageType[message.type]` (`src/channel.ts:32, 44`).
2. **Mismatch with synchronous WASM execution.** `typed-channel` 0.11 highlights cooperative `AbortSignal` cancellation (`{ rpc: "abort" }`). When user code runs an infinite loop in QuickJS or MicroPython, the worker's JavaScript event loop is completely blocked and never reads `{ rpc: "abort" }`. Glyphide still requires `worker.terminate()`, `#recoveryPromise`, and QuickJS's native interrupt handler.
3. **Unnecessary transport churn.** `TypedChannelTransport` exposes only `{ on, emit }` and lacks `terminate()`. Glyphide would still have to wrap `Worker` for termination and rewrite `DirectTransport` for headless tests.

### 3.2 Can we salvage only part of its design into Glyphide?

**Yes.** Four concrete patterns transfer cleanly to Glyphide with zero external dependencies and full JSON-RPC 2.0 compliance:

1. **Mirrored protocol type maps in `@glyphide/rpc-protocol/types`.**
   Define `HostToEngineRequests`, `EngineToHostRequests`, and `EngineToHostNotifications` as a single source of truth, using `typed-channel`'s function-map pattern (`(params) => Result`). This lets `MessageBus` and `EngineOrchestrator` infer request params and response types automatically, removing casts such as `orchestrator.ts:154`, `orchestrator.ts:328`, `quickjs-adapter.ts:194`, and `mock-adapter.ts:214`.
2. **Zero-cost type witnesses and typed adapter handlers.**
   Glyphide already uses a phantom-type pattern in `EngineWorkerFactory<TPayload>` (`orchestrator.ts:51-68`). Extending this idea to typed request handler maps eliminates repetitive `switch (message.method)` blocks across all three engine adapters while keeping `@glyphide/rpc-protocol/guards` in front of every handler.
3. **Cleanup-returning `on()` subscriptions.**
   Replacing the single mutable `transport.onMessage` slot with `on(handler): () => void` prevents accidental listener overwrites and simplifies cleanup.
4. **Native `AbortSignal` support on `EngineOrchestrator` methods.**
   Accepting `{ signal?: AbortSignal }` on `init()`, `run()`, and `reset()` removes the `raceWithAbort` workaround in `apps/editor/src/core/models/engine.ts:366-382` and gives clean cancellation for async `ENGINE.INPUT_REQUEST` waits.

### 3.3 What is the real contribution of `typed-channel`?

The real contribution of `typed-channel` is **ergonomic compile-time TypeScript design**, not runtime defense or transport machinery:

- **Mirrored directional contracts.** One shared type file guarantees both peers stay in sync for message names, payload types, and RPC return types.
- **Zero-cost `requests()` type witness (`src/createTypedRpcChannel.ts:74-80`) and `ValidRequests<T>` (`src/types.ts:134-140`).** These catch ambiguous optional parameters at compile time without emitting runtime code.
- **Native platform cancellation.** Using standard `AbortSignal` (plus `AbortSignal.timeout` and `AbortSignal.any`) avoids custom timeout APIs and ties unmount lifecycle directly to pending requests.
- **Minimal transport seam.** A two-method transport (`on` returning a cleanup function, `emit`) works across Workers, iframes, `BroadcastChannel`, and `EventTarget`.

For trusted same-origin UI workers (such as Evil Martians' Harmonizer palette generator), `typed-channel` solves boilerplate cleanly in ~1 kB. For an untrusted code execution sandbox like Glyphide, compile-time types are only half the boundary.

### 3.4 What code would it replace, and what is the execution performance impact?

#### Code Replaced vs Retained

- **Would replace (~350 to 400 LOC):**
  - `packages/orchestrator/src/message-bus.ts` (148 LOC) — at the cost of losing JSON-RPC 2.0 validation and malformed-envelope rejection
  - `packages/orchestrator/src/promise-registry.ts` (83 LOC)
  - Worker message plumbing in `quickjs-worker.ts` (20 LOC), `micropython-worker.ts` (20 LOC), `mock-worker.ts` (37 LOC)
  - `MockEngineAdapter.#pendingInputs` (~35 LOC) and `switch (message.method)` dispatch across the three adapters (~45 LOC)
  - Part of `worker-transport.ts` (39 LOC) — a wrapper would still be required for `worker.terminate()`
- **Cannot replace (~850+ LOC):**
  - `EngineOrchestrator` lifecycle (`#spawnTransport`, `interrupt()`, `#recoveryPromise`, hard timeout watchdog)
  - `DirectTransport` (requires a custom `TypedChannelTransport` implementation)
  - `OutputRateLimiter` in QuickJS and MicroPython
  - Runtime validation guards (`@glyphide/rpc-protocol/guards`) and conformance tests

#### Execution Performance Impact

WASM code execution speed inside QuickJS and MicroPython does not change. On the messaging layer itself, `typed-channel` has a **slight net negative** runtime impact for Glyphide's workload:

1. **Redundant `postMessage` on every completed RPC.**
   In `src/createTypedRpcChannel.ts:212-215, 235`, resolving a pending request calls `settle()`, which unconditionally executes `transport.emit({ rpc: "abort", id, type })`. That design exists so multi-peer `BroadcastChannel` responders cancel after the first winner. On Glyphide's 1-to-1 Worker link, it triggers one unnecessary `postMessage` structured clone and worker wakeup after every `INIT`, `RUN`, `RESET`, and `INPUT_REQUEST`.
2. **Double listener invocation on the high-frequency output path.**
   `createTypedRpcChannel` registers two separate `transport.on(...)` listeners on the same transport (`src/channel.ts:59` and `src/createTypedRpcChannel.ts:168`). Every incoming `ENGINE.OUTPUT` notification (up to 5,000 messages per second) runs two `addEventListener("message")` callbacks on the main thread.
3. **Extra per-request allocations.**
   Each RPC call allocates an `AbortController`, a `{ signal }` context object, a `Math.random().toString(36).slice(2)` string, and four closures (`stopWaiting`, `settle`, `abort`, `onAbort`).
4. **Bundle size.**
   `createTypedRpcChannel` + `createPostMessageTransport` adds ~1.08 kB brotli. That is negligible relative to the QuickJS and MicroPython WASM bundles, and roughly equal to Glyphide's existing minified bus and guards.

#### Bonus Finding: Easy Performance Win in Glyphide Today

During this audit, we observed redundant runtime validation inside Glyphide itself:

- `MessageBus.#handleMessage` (`packages/orchestrator/src/message-bus.ts:91-106`) checks `isJsonRpcOk`, `isJsonRpcFail`, `isJsonRpcRequest`, and `isJsonRpcNotification`.
- `EngineOrchestrator.#handleMessage` (`packages/orchestrator/src/orchestrator.ts:291-299`) immediately re-runs the exact same four guards on the message that `MessageBus` just validated.

Switching `MessageBus` to dispatch to typed callbacks (`onOk`, `onFail`, `onRequest`, `onNotification`) or a pre-tagged discriminated union removes this duplicate pass and cuts per-message guard work in half on the 5,000 msg/s `ENGINE.OUTPUT` hot path without weakening any security defense.

---

## 4. Recommended Action Plan (If Pursued)

1. **Add a typed JSON-RPC method contract map** in `packages/rpc-protocol/src/types.ts` (mapping `EngineMethod` keys to typed `params` and `result` shapes).
2. **Eliminate duplicate guard checks** between `MessageBus` (`packages/orchestrator/src/message-bus.ts`) and `EngineOrchestrator` (`packages/orchestrator/src/orchestrator.ts`) by dispatching classified callbacks directly.
3. **Add optional `{ signal?: AbortSignal }` support** to `EngineOrchestrator.init()`, `run()`, and `reset()`, then simplify `raceWithAbort` in `apps/editor/src/core/models/engine.ts`.
4. **Add a shared bidirectional RPC helper** for adapters if QuickJS or MicroPython adopts `ENGINE.INPUT_REQUEST`, avoiding another copy of `MockEngineAdapter.#pendingInputs`.
