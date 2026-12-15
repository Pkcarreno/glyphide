# Specification: Typed JSON-RPC Messaging, Single-Pass Bus Dispatch, and Cooperative Abort

- **Scope**: `@glyphide/rpc-protocol`, `@glyphide/orchestrator`, `@glyphide/quickjs-engine`, `@glyphide/micropython-engine`, `@glyphide/mock-engine`, `@glyphide/integration-tests`, and `apps/editor`
- **Reference**: `docs/research/typed-channel-evaluation.md` and `GLOSSARY.md`

---

## Problem Statement

Glyphide exchanges JSON-RPC 2.0 messages between the host and sandboxed engines over a custom Transport and Message Bus. Runtime envelope checks are strict, but four structural gaps hurt ergonomics, runtime efficiency, and cancellation clarity.

1. **Untyped method and payload contracts.** The Message Bus accepts plain string method names and unknown parameters. Orchestrator call sites and engine adapters cast parameters and results by hand. Typos and wrong payload shapes compile without error.
2. **Duplicate runtime checks on the output path.** The Message Bus runs four JSON-RPC type guards on every incoming message. The orchestrator then runs the same four guards again. Under 5,000 output messages per second, this doubles guard work for zero security gain.
3. **Mutable Transport slot and missing payload guards.** The Transport exposes one mutable callback property instead of a cleanup function. Incoming output and initialization payloads also lack runtime type guards at the host boundary.
4. **No native Abort on orchestrator calls.** The editor wraps reset and run calls in a local promise racer. Aborting a run in the editor leaves pending promises and timeout timers alive inside the orchestrator.

---

## Solution

Keep 100% of the JSON-RPC 2.0 wire format and runtime defenses. Adopt three targeted patterns across the messaging stack:

1. **Typed protocol contract and payload guards.** Add bidirectional method-to-payload maps, a discriminated host-to-engine request union, and engine-to-host payload guards to `@glyphide/rpc-protocol`.
2. **Cleanup-based Transport and single-pass Message Bus.** Replace the mutable Transport callback property with a subscription method that returns a cleanup function. Dispatch classified callbacks directly from the Message Bus after one guard pass.
3. **Pure cooperative Abort.** Accept an optional abort signal on orchestrator `init`, `run`, and `reset` calls. Clear pending promises and timers cleanly without conflating Abort with Interrupt.
4. **Typed adapter dispatch.** Decode incoming messages in all three engine adapters through the discriminated request guard so manual parameter casts disappear.

---

## User Stories

1. As a protocol maintainer, I want one TypeScript map for host-to-engine requests, so that method names and payloads stay in sync.
2. As a protocol maintainer, I want typed maps for engine-to-host requests and notifications, so that output and input contracts match across packages.
3. As a bus caller, I want compile-time errors for wrong method names or payloads, so that protocol typos fail during typechecking.
4. As an engine maintainer, I want extensible initialization parameters with optional language and memory limit, so that all engines initialize without casts.
5. As a host developer, I want the outgoing run contract to require a string code field, so that callers never omit program source.
6. As an adapter maintainer, I want a discriminated request union and guard, so that method switches narrow parameters without manual casts.
7. As a Mock engine maintainer, I want the receiver guard to allow missing code on run, so that existing fallback tests stay green.
8. As a protocol maintainer, I want the interrupt method kept in the contract, so that Mock engine compatibility stays intact.
9. As a security engineer, I want the JSON-RPC 2.0 wire format unchanged, so that every conformance test passes without edits.
10. As a host developer, I want runtime validation on incoming output notifications, so that malformed output drops silently without crashing the editor.
11. As a host developer, I want malformed input request parameters to default to an empty prompt, so that user input stays resilient.
12. As a host developer, I want initialization results checked for core capabilities while keeping timeout optional, so that malformed init fails fast.
13. As a Transport author, I want subscriptions to return a cleanup function, so that callers unsubscribe cleanly without overwriting listeners.
14. As a test maintainer, I want the worker Transport to support mock workers with only `onmessage`, so that existing test mocks still work.
15. As a test maintainer, I want the direct Transport to use the same cleanup subscription contract, so that both Transports stay interchangeable.
16. As an editor user, I want single-pass Message Bus dispatch, so that high-frequency output avoids redundant guard checks.
17. As an orchestrator maintainer, I want the orchestrator to drop low-level JSON-RPC guard imports, so that validation lives in one layer.
18. As an orchestrator caller, I want an optional abort signal on `init`, `run`, and `reset`, so that I can cancel requests cleanly.
19. As a caller passing an already-aborted signal, I want immediate rejection before sending, so that cancelled work never reaches the worker.
20. As a caller aborting an in-flight request, I want the raw abort reason back, so that I can inspect `AbortError` directly.
21. As a caller aborting an in-flight request, I want pending entries and timeout timers cleared immediately, so that no timers leak.
22. As a caller aborting a run during automatic recovery, I want immediate rejection while recovery finishes in the background, so that the engine recovers.
23. As a caller using Abort, I want Abort never to trigger Interrupt automatically, so that cooperative cancellation stays distinct from worker destruction.
24. As an editor maintainer, I want `reset` and `run` to take the abort signal directly, so that redundant racing wrappers disappear.
25. As a new contributor, I want clear domain terms in the glossary, so that Transport, Message Bus, Terminate, Interrupt, and Abort stay distinct.

---

## Implementation Decisions

### 1. Protocol Contract and Runtime Guards (`@glyphide/rpc-protocol`)

- Keep `@glyphide/rpc-protocol` pure with zero external dependencies and no router classes. Export only types, constants, and guard functions.
- Keep the JSON-RPC 2.0 wire format and all existing envelope guards unchanged.
- Define one host-to-engine request map covering `INIT`, `RUN`, `ENGINE.RESET`, and `ENGINE.INTERRUPT`.
- Make initialization parameters extensible with optional `language`, optional `memoryLimit`, and extra engine-specific keys.
- Require a string `code` field on outgoing `RUN` requests. Keep `ENGINE.RESET` parameterless and preserve `ENGINE.INTERRUPT` for Mock engine compatibility.
- Define engine-to-host maps for `ENGINE.INPUT_REQUEST` (request) and `ENGINE.OUTPUT` (notification).
- Export a discriminated host-to-engine request union and a matching runtime guard for adapter decoding. On the receiver side of `RUN`, accept omitted `code` so adapters keep the empty-string fallback.
- Export a runtime guard for engine output payloads requiring a plain object with a string `type` field.
- Export a runtime guard for initialization results requiring a plain object with `id`, `isInterruptible`, `isStateful`, and string array `supportedLanguages`. Keep `timeout` optional so the orchestrator applies its 30-second fallback.

### 2. Transport Contract (`@glyphide/orchestrator`)

- Replace the mutable callback property on the Transport contract with a subscription method that returns a cleanup function.
- Detect an existing Transport in the normalization helper by checking for the subscription method instead of the old callback property.
- Back the worker Transport with an internal listener set fed by the worker's `onmessage` handler. Existing worker mocks that define only `onmessage` keep working.
- Back the direct in-process Transport with the same internal listener set and cleanup function. Clear all listeners on Terminate.
- Keep `terminate` on the Transport contract because blocked WASM threads require hard destruction.

### 3. Single-Pass Message Bus (`@glyphide/orchestrator`)

- Accept a classified handlers object in the Message Bus constructor with four callbacks: success response, failure response, incoming request, and incoming notification.
- Run the JSON-RPC envelope guards once inside the Message Bus and call the matching callback directly. Allocate zero wrapper objects per message.
- Keep fail-fast rejection for malformed response envelopes that carry a valid identifier. Route them to the failure callback with an invalid-request protocol error.
- Type outgoing request dispatch against the host-to-engine request map so method names and parameters check at compile time.
- Store the Transport cleanup function and call it when the Message Bus terminates.

### 4. Orchestrator Validation and Cooperative Abort (`@glyphide/orchestrator`)

- Remove all redundant JSON-RPC guard calls from the orchestrator. Subscribe directly to the four classified Message Bus callbacks.
- Enforce engine-to-host payload guards at the host boundary:
  - Drop `ENGINE.OUTPUT` notifications silently when output payload validation fails.
  - Keep the empty-string prompt fallback for `ENGINE.INPUT_REQUEST` when parameters are missing or non-object.
  - Reject `init` with a protocol error when initialization capabilities fail validation. Keep the 30-second default when `timeout` is missing or invalid.
- Accept optional request options with an optional abort signal on `init`, `run`, and `reset`:
  - Reject immediately with the signal reason if already aborted before dispatch, and send no message.
  - Race the active recovery promise against the signal during `run`, letting background recovery complete normally.
  - On mid-flight abort, remove the pending entry from the promise registry, clear the timeout timer, and detach the abort listener.
  - Reject with the unwrapped signal reason instead of wrapping it in a failure message.
  - Never trigger Interrupt automatically on Abort. Keep Interrupt explicit and tied to the hard timeout watchdog.
  - Ignore any late response that arrives for an already-aborted request identifier.

### 5. Engine Adapters and Editor Integration

- Update the QuickJS, MicroPython, and Mock adapters to validate incoming requests with the discriminated protocol guard. Remove manual parameter casts while keeping existing behavior intact.
- Pass the active abort signal directly to orchestrator `reset` and `run` calls inside the editor engine model. Keep the local abort race helper only for reactive engine memo resolution.
- Update every internal monorepo consumer and test double of the Transport and Message Bus contracts in the same change.

---

## Testing Decisions

### Principles

- Test observable behavior at package boundaries, not private internals or call counts.
- Reuse existing seams at the highest level. Introduce zero new seams.

### Seams

1. **Primary Seam — `RpcTransport` (highest seam below the orchestrator).**
   Use the existing Transport seam in orchestrator tests, Message Bus tests, and protocol conformance tests. Cover subscription cleanup, single-pass routing, malformed-envelope fail-fast rejection, payload guards, and every Abort path.
2. **Protocol Guard Seam — `@glyphide/rpc-protocol` pure functions.**
   Add positive and adversarial unit tests for the new request, output, and capability guards. Add compile-time type tests for strict outgoing calls and discriminated adapter narrowing.
3. **Adapter and Editor Seams — existing adapter, integration, and editor suites.**
   Run all QuickJS, MicroPython, Mock, integration, and editor engine model tests. Confirm zero regressions in protocol conformance, empty-parameter `RUN` fallback, and editor cancellation flows.

### Prior Art

- Envelope guard tests in `@glyphide/rpc-protocol`
- Transport, Message Bus, and Orchestrator tests in `@glyphide/orchestrator`
- Cross-package JSON-RPC 2.0 conformance tests in `@glyphide/integration-tests`
- Engine model lifecycle tests in `apps/editor`

---

## Out of Scope

- Adding `typed-channel` or any external runtime messaging dependency.
- Changing the JSON-RPC 2.0 wire format or error code schema.
- Extracting a shared bidirectional worker RPC helper for `ENGINE.INPUT_REQUEST`.
- Changing how `updateEngineConfig` handles an active run (configuration updates continue to Terminate and re-initialize a fresh worker).
- Creating an ADR for rejecting `typed-channel`.

---

## Further Notes

- Pure cooperative Abort leaves a single-threaded worker running until its current synchronous task finishes. Late output can still arrive until the caller invokes Interrupt or Terminate, matching `GLOSSARY.md`.
- Supporting research lives in `docs/research/typed-channel-evaluation.md`.
