# Specification: QuickJS Engine Migration to `vercel-labs/quickjs-wasi`

- **Scope**: `@glyphide/quickjs-engine`, `@glyphide/editor` (build, PWA, and size-limit config), `@glyphide/integration-tests`, and security docs
- **Reference**: `GLOSSARY.md`, ADR 0001, ADR 0002, ADR 0004, ADR 0005, Threat Model, and QuickJS-WASI Migration Feasibility Evaluation

---

## Problem Statement

Users expect Glyphide to execute modern JavaScript safely inside the browser. Untrusted code must not leak local services, credentials, or origin storage, and must not freeze the app. Contributors also expect the WebAssembly runtime to stay maintained and enforce memory and timeout limits accurately.

Today, `@glyphide/quickjs-engine` depends on `quickjs-emscripten-core` and `@jitl/quickjs-wasmfile-release-sync` (`0.32.0`). That setup breaks expectations in four ways:

1. **Stalled upstream maintenance.** `quickjs-emscripten` shipped zero npm releases after February 2026 and zero commits after July 2026. Community upgrade PRs for Bellard QuickJS and QuickJS-NG stay unmerged.
2. **Unpatched sandbox memory defects.** In `0.32.0`, runtime memory limits fail to accumulate large strings and TypedArrays across both Bellard and QuickJS-NG builds. The Bellard build also exposes an Out-of-Memory use-after-free in backtrace construction reachable from untrusted code.
3. **Missing ECMAScript 2026 support without a safe in-family upgrade.** Switching to the `0.32.0` QuickJS-NG Emscripten build drops ES2025 RegExp duplicate named groups and modifiers. That build also misses ES2026 features and exposes 10 post-`v0.12.1` QuickJS-NG security advisories.
4. **Unnecessary custom runtime plumbing.** Glyphide maintains ~360 lines of custom prelude and Host Bridge code for `DOMException`, `atob`/`btoa`, `performance`, and `Promise` rejection tracking. QuickJS-NG and `quickjs-wasi` now supply those capabilities natively.

---

## Solution

Migrate `@glyphide/quickjs-engine` from `quickjs-emscripten` to `vercel-labs/quickjs-wasi` (exact version `3.11.0`, core `quickjs.wasm` only). Preserve every public package export, JSON-RPC 2.0 contract, and security invariant:

1. **Swap the WebAssembly runtime behind the existing adapter boundary.** Replace `quickjs-emscripten-core` and `@jitl/quickjs-wasmfile-release-sync` inside `@glyphide/quickjs-engine` with `quickjs-wasi` core `quickjs.wasm`. Leave `@glyphide/orchestrator`, `@glyphide/rpc-protocol`, `@glyphide/network-policy`, and `@glyphide/editor` UI code untouched.
2. **Adopt core QuickJS-NG built-ins and native rejection tracking.** Keep core intrinsics enabled so `DOMException`, `atob`/`btoa`, `performance.now()`, and `performance.timeOrigin` run natively inside `quickjs.wasm` at zero extra byte cost. Adopt native host unhandled-rejection tracking and delete the custom `Promise` wrapper, `DOMException` class, `performance` bridge, and `atob`/`btoa` bridges.
3. **Preserve all sandbox boundaries and Host Bridges.** Keep `@glyphide/network-policy` on `fetch`, primordial-safe preludes, null-prototype Host Bridge payloads, and dynamic `import()` blocking. Keep strict Content Security Policy compatibility and accurate memory, stack, and timeout limits.
4. **Isolate dual-environment WASM loading and update lazy bundle budgets.** Cache one compiled WebAssembly module for browser Workers and Node test runs. Guard `Symbol.dispose` before module import for older browsers, and update Vite, Workbox, and size-limit rules for `quickjs.wasm`.

---

## User Stories

1. As a JavaScript user, I want ES2026 features (`using`, `DisposableStack`, `Uint8Array` base64/hex, `Array.fromAsync`, `JSON.rawJSON`, `Iterator.zip`), so that modern snippets run without errors.
2. As a JavaScript user, I want existing ES2023, ES2024, and ES2025 features (including RegExp duplicate named groups and modifiers), so that shared snippets keep working.
3. As a JavaScript user, I want `eval`, `Function`, and guest prototype mutations to work inside WebAssembly memory, so that ADR 0004 ergonomics stay intact.
4. As a JavaScript user, I want all `console` methods to produce identical Output Entries and binary batches, so that the Console Pane renders without regression.
5. As a JavaScript user, I want timers, `queueMicrotask`, and `fetch` to follow ADR 0001 await-until-idle semantics, so that `Interrupt` works predictably on async code.
6. As a JavaScript user, I want unhandled rejections (including `Promise.try` and `async` functions) reported at microtask drain, so that async failures stay visible.
7. As a JavaScript user, I want native `DOMException` with `Error` inheritance and all 25 legacy constants, so that Web API errors behave like browser errors.
8. As a JavaScript user, I want native `atob` and `btoa` with Latin-1 round-trips, `InvalidCharacterError`, and `TypeError` on missing args, so that base64 helpers match WebIDL.
9. As a JavaScript user, I want monotonic sub-millisecond `performance.now()` and `performance.timeOrigin` anchored to context creation across `INIT` and `Reset`, so that benchmarks stay accurate.
10. As a JavaScript user, I want `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `Headers`, `AbortController`, `Response`, `fetch`, `crypto`, and `structuredClone` parity, so that scripts keep working.
11. As a JavaScript user, I want `new Date()` to reflect my host local timezone, so that date formatting stays consistent.
12. As a user running untrusted JavaScript, I want large strings and `ArrayBuffer`s counted against `memoryLimit` with clean OOM recovery, so that memory bombs cannot bypass limits.
13. As a user running untrusted JavaScript, I want synchronous infinite loops stopped at `timeout` without killing the Transport, so that the editor stays responsive.
14. As a user running untrusted JavaScript, I want deep recursion caught as `RangeError` within a bounded stack limit, so that recursive payloads recover cleanly.
15. As a user running untrusted JavaScript, I want an escaped WASM trap to dispose the VM cleanly, so that the next `INIT` or `Reset` recovers.
16. As a user running untrusted JavaScript, I want guest prototype mutations unable to corrupt Host Bridges, so that `SEC-QJS-02` holds without exception.
17. As a user running untrusted JavaScript, I want `fetch` to keep enforcing `@glyphide/network-policy`, so that `SEC-NET-01` through `SEC-NET-05` stay intact.
18. As a user running untrusted JavaScript, I want dynamic `import()` rejected by default and host globals absent, so that `SEC-QJS-01` holds.
19. As a user on older Safari or WebKit lacking `Symbol.dispose`, I want the QuickJS Worker to initialize cleanly, so that browser support does not regress.
20. As a production user, I want `quickjs.wasm` loaded lazily under `script-src 'self' 'wasm-unsafe-eval'` with zero CSP violations, so that startup speed and PWA security stay intact.
21. As an orchestrator maintainer, I want zero breaking changes to `@glyphide/quickjs-engine` entrypoints or JSON-RPC contracts, so that `@glyphide/orchestrator` and UI modules stay untouched.
22. As a repository maintainer, I want `quickjs-wasi` pinned to exact version `3.11.0` without experimental `.so` extensions, so that upstream changes never enter silently.
23. As a repository maintainer, I want custom `DOMException`, `performance`, `atob`/`btoa` bridges, and `TrackedPromise` deleted, so that Glyphide maintains less custom glue.
24. As a security maintainer, I want the Threat Model, package architecture notes, and ADR 0005 updated together, so that documented boundaries match the running WASI engine.

---

## Implementation Decisions

### 1. Package Dependency and Compatibility Guard

- Replace `quickjs-emscripten-core` and `@jitl/quickjs-wasmfile-release-sync` inside `@glyphide/quickjs-engine` with exact `"quickjs-wasi": "3.11.0"` (no caret range).
- Load only core `quickjs.wasm`. Omit all `.so` extensions (`url.so`, `crypto.so`, `headers.so`, `encoding.so`, `structured-clone.so`) because their dynamic linking ABI stays experimental and browser-backed Host Bridges avoid heavy duplicate parsers.
- Run a minimal `Symbol.dispose` compatibility guard before importing `quickjs-wasi` in both the Dedicated Web Worker entry and adapter entry.
- Keep all four public exports of `@glyphide/quickjs-engine` (`./adapter`, `./types`, `./worker`, `./worker-factory`), `QuickJSEngineConfig`, and JSON-RPC 2.0 contracts unchanged.

### 2. Dual-Environment WebAssembly Module Loading

- Isolate WebAssembly loading in one internal loader module inside `@glyphide/quickjs-engine`. Cache a single compiled `WebAssembly.Module` promise across `INIT` and `Reset`, and clear it on failure so later `INIT` calls retry.
- In browser Dedicated Web Workers, resolve `quickjs.wasm` and compile with `WebAssembly.compileStreaming`. Fall back to `fetch` plus `WebAssembly.compile` when streaming compilation fails.
- In Node test environments, read `quickjs.wasm` from disk through dynamic Node imports so browser Worker bundles stay free of `node:*` imports.
- Keep background preloading via `preloadQuickJSModule()` so Worker startup overlaps WASM loading with host initialization.

### 3. Adapter Lifecycle, Limits, Interrupts, and `Reset`

- Replace separate runtime and context handles with one `quickjs-wasi` VM instance per initialized context, built from the cached `WebAssembly.Module`.
- Pass validated `memoryLimit` on VM creation and keep `maxStackSize` at its internal `256 KiB` default (not an Engine Parameter). Omit `moduleLoader` so dynamic `import()` fails closed (`SEC-QJS-01`), and omit `timezoneOffset` so guest `Date` uses host local time.
- Pass one `interruptHandler` closure on VM creation reading mutable per-run deadline state. Return `true` when armed and past deadline, and trigger due Output Batch flushes during synchronous execution.
- Catch guest `JSException` errors and detect escaped WebAssembly traps (`vm.isDisposed`). Report standard JSON-RPC errors and leave the adapter recoverable on the next `INIT` or `Reset`.
- On `Reset`, advance context generation, cancel active timers and fetches, dispose rejection handles and runtime hooks, and dispose the VM. Then asynchronously create a fresh VM from the cached `WebAssembly.Module` with preludes re-injected, guarding against concurrent `INIT` or `Reset` races.
- Defer linear-memory `vm.snapshot()` and `QuickJS.restore()` optimization until real `Reset` latency benchmarks justify it.

### 4. Native Core Intrinsics and Unhandled Rejection Tracking

- Keep `Intrinsics.ALL` enabled so QuickJS-NG supplies native `DOMException`, `atob`/`btoa`, and `performance` (`now()` and `timeOrigin`) inside `quickjs.wasm`.
- Override `wasi.clock_time_get` on VM creation so `CLOCK_MONOTONIC` returns monotonic host `performance.timeOrigin + performance.now()` in nanoseconds (clamped against backward steps). Keep `CLOCK_REALTIME` on wall-clock time, and delete the custom `performance` Host Bridge and prelude block.
- Delete the custom `DOMException` class from the `fetch` prelude. Capture the native `DOMException` constructor as a primordial before guest code runs.
- Delete the custom `atob` and `btoa` Host Bridges and base64 prelude codec. Wrap captured native `atob` and `btoa` in a minimal `arguments.length < 1` `TypeError` guard for WebIDL parity.
- Replace `TrackedPromise` in the Web APIs prelude with native `onUnhandledRejection`. Track pending reason handles in a host map keyed by `promise.identity`: store duplicates when `isHandled` is `false`, delete and dispose when `isHandled` becomes `true`, flush remaining handles as `Uncaught (in promise):` error Output Entries at microtask drain, and dispose all handles on `Reset` or `Terminate`.

### 5. Primordial Hygiene and Null-Prototype Payloads (`SEC-QJS-02`)

- Capture `Object.create` in the Web APIs prelude and return a private `createNullObject` hook to the adapter during initialization (never exposed on `globalThis`).
- Build every host-to-guest structured payload (`fetch` response payload, `fetch` error payload, and `TextEncoder.encodeInto` result) via `createNullObject` plus `vm.defineProp`. This keeps Host Bridges immune to both getters and setters on guest `Object.prototype`.
- Keep all remaining Host Bridges (`console`, timers, `fetch`, `URL`, `TextEncoder`, `TextDecoder`, `crypto`) and preludes (`URL`, `URLSearchParams`, `Headers`, `AbortController`, `AbortSignal`, `Response`, `fetch`, `structuredClone`) primordial-safe and backed by `@glyphide/network-policy`.
- Use `handle.isPromise`, `handle.promiseState`, and `handle.promiseResult` for safe synchronous return-value dumping after `evalCode`.

### 6. Build, PWA Caching, Bundle Budgets, and Documentation

- Update Vite lazy-chunk filters and Workbox precache ignore patterns in `@glyphide/editor` so `quickjs.wasm` and QuickJS Worker chunks load lazily and cache via `CacheFirst`. Remove Emscripten-only patterns that no other engine emits.
- Update the `QuickJS WASM Assets` entry in size-limit configuration to match `quickjs-*.wasm` and raise its Brotli limit to the measured core size plus small headroom. Keep `Editor Initial JS Shell` and `Engine Workers JS` budgets intact.
- Mark ADR 0005 as `accepted`, update the `@glyphide/quickjs-engine` package guide, and update the static Threat Model document for the WASI linear memory boundary, `maxStackSize` probes, and `64 KiB` OOM headroom.

---

## Testing Decisions

Good tests assert external observable behavior through existing seams, not internal `quickjs-wasi` handle mechanics, WASI shims, or prelude internals. No new seams are required because Glyphide already maintains three high-level seams:

1. **Adapter JSON-RPC Seam (Tier 1, `@glyphide/quickjs-engine` unit tests):** Drive `QuickJSEngineAdapter` via `ENGINE.INIT`, `ENGINE.RUN`, and `ENGINE.RESET` messages and assert responses and decoded `OutputBatch` notifications. Prior art: existing adapter, worker-factory, and worker unit suites. Update assertions only where QuickJS-NG V8-style error wording differs from Bellard (`RangeError: Maximum call stack size exceeded`, unquoted `ReferenceError` names). Add behavioral tests for:
   - ES2026 features (`using`, `DisposableStack`, `Uint8Array` base64/hex, `Array.fromAsync`, `JSON.rawJSON`).
   - Unhandled rejections from `Promise.try` and `async` functions via native tracking, plus late `.catch()` suppression before flush.
   - Large string and `ArrayBuffer` `memoryLimit` enforcement (regression for `quickjs-emscripten#271`) and post-OOM recovery.
   - Deep recursion throwing `RangeError` with follow-up execution succeeding.
   - Missing `Symbol.dispose` compatibility guard.
2. **Orchestrator and Cross-Package Security Seam (Tier 2, `@glyphide/integration-tests`):** Drive QuickJS through `EngineOrchestrator` and `RpcTransport` across `integration` and `security` Vitest projects (`protocol-conformance`, `orchestrator-quickjs`, `sandbox-isolation`, `resource-limits`, `network-security`, and `error-recovery`). Prior art: unified Vitest security suite from ADR 0004.
3. **Real Browser Dedicated Web Worker Seam (Tier 3, `@glyphide/editor` Playwright E2E and evals):** Run the production build in real Chromium verifying Dedicated Web Worker isolation, `fetch` policy blocking, dynamic `import()` rejection, and zero CSP or console errors. Prior art: Chromium E2E security suite, `pnpm eval:size`, and `pnpm eval:perf` (comparing cold-start and `Reset` latency against baseline).

---

## Out of Scope

- Loading `quickjs-wasi` dynamically linked `.so` extensions (`url.so`, `crypto.so`, `headers.so`, `encoding.so`, `structured-clone.so`).
- Using `vm.snapshot()` / `QuickJS.restore()` for `Reset` (deferred until `pnpm eval:perf` shows a need) or experimental compact checkpoints.
- Adding `Temporal` or `Intl` (ECMA-402), which upstream `quickjs-ng` does not implement.
- Exposing `maxStackSize` or `timezoneOffset` as Editor Settings or RPC Engine Parameters.
- Modifying `@glyphide/micropython-engine`, `@glyphide/orchestrator`, `@glyphide/rpc-protocol`, `@glyphide/network-policy`, or `@glyphide/editor` UI components.
- Waiting for `quickjs-wasi` to update from `quickjs-ng v0.18.0` to `v0.19.0`.

---

## Further Notes

- **Upstream `v0.19.0` follow-up:** `quickjs-wasi@3.11.0` bundles `quickjs-ng v0.18.0`. When `quickjs-wasi` publishes a `v0.19.0` build (adding PR `#1923` internal memory fixes and long async stack traces), Glyphide can adopt it with one version bump and zero adapter rework.
- **Browser support floor:** `quickjs.wasm` uses WASM `extended-const` (Chrome 112+, Firefox 114+, Safari 17+), and `quickjs-wasi` uses `String.prototype.isWellFormed()` (Baseline 2024). The `Symbol.dispose` guard prevents import errors on older WebKit builds in that range.
- **Bundle impact expectation:** Core `quickjs.wasm` adds `+69.6 KiB` gzip (`~45–60 kB` Brotli) to the lazy Dedicated Web Worker asset. Initial editor shell load stays unaffected because the asset loads outside HTML preload and Workbox precache.
