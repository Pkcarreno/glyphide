# QuickJS-WASI Migration Feasibility Evaluation

**Evaluation Date:** 2026-12-26
**Scope:** Evaluate migrating `@glyphide/quickjs-engine` from `quickjs-emscripten-core@0.32.0` (`@jitl/quickjs-wasmfile-release-sync@0.32.0`) to `vercel-labs/quickjs-wasi` (`quickjs-wasi@3.11.0`).

---

## Executive Summary

**Verdict:** Migrating to `vercel-labs/quickjs-wasi` (core `quickjs.wasm` only) is **technically feasible and conditionally worthwhile** if you accept single-maintainer Labs risk and a `+69.6 KiB` gzip WebAssembly (WASM) size increase.

Four primary-source facts drive this conclusion:

1. **`quickjs-emscripten` is stalled and carries unpatched sandbox bugs.** `justjake/quickjs-emscripten` published `0.32.0` on `2026-02-16` after a 17-month gap, with zero npm releases since and zero commits since `2026-07-23`. Both `0.32.0` variants suffer from broken `setMemoryLimit` accounting on large allocations ([Issue #271](https://github.com/justjake/quickjs-emscripten/issues/271)). Bellard `0.32.0` also carries an Out-of-Memory (OOM) use-after-free in `build_backtrace` ([Issue #285](https://github.com/justjake/quickjs-emscripten/issues/285)).
2. **Switching to `@jitl/quickjs-ng-wasmfile-release-sync@0.32.0` does not solve the gap.** Glyphide's current Bellard build (`f1139494`, `2025-12-22`) already covers ES2023, ES2024, and full ES2025. The `0.32.0` QuickJS-NG build (`v0.12.1`) loses ES2025 RegExp duplicate named groups and modifiers, misses ES2026 features, and exposes 10 post-`v0.12.1` QuickJS-NG security advisories.
3. **`vercel-labs/quickjs-wasi@3.11.0` fits Glyphide's browser and security architecture.** It runs in Dedicated Web Workers with standard `WebAssembly` APIs, zero runtime dependencies, zero `node:*` imports, and strict CSP compatibility (`script-src 'self' 'wasm-unsafe-eval'`). It bundles `quickjs-ng v0.18.0` (ES2023 to ES2025 plus major ES2026), accurate OOM-headroom memory limits, `JS_SetInterruptHandler`, WASM stack probes, prototype-safe C host bridges, and full linear-memory snapshots.
4. **Adoption carries real trade-offs.** `quickjs-wasi` is a 9.5-month-old `vercel-labs` package where one maintainer authored 80% of commits and shipped three major versions in 2026. Core `quickjs.wasm` is `69.6 KiB` larger (gzip) than current Bellard WASM. Also, `dist/index.js` requires `Symbol.dispose` at runtime, and `3.11.0` does not yet include the `quickjs-ng v0.19.0` (`2026-12-23`) security release.

### Recommended Path

Adopt a **two-gate phased plan** instead of an immediate full rewrite:

- **Gate 1 (Before starting):** Wait for `quickjs-wasi` to update its submodule to `quickjs-ng v0.19.0` (security fixes in `quickjs-ng/quickjs#1923`), or confirm you accept `v0.18.0` until that release lands.
- **Gate 2 (Phase 1 migration, 3 to 5 days):** Replace `quickjs-emscripten-core` inside `packages/quickjs-engine` with `quickjs-wasi` core (`quickjs.wasm` only). Keep Glyphide's existing preludes and browser-backed host bridges (`URL`, `TextEncoder`, `TextDecoder`, `crypto`, `fetch`, `console`) to preserve `SEC-QJS-01..03` and `SEC-NET-01..05` without loading heavy `.so` extensions. Validate with all three security tiers plus `pnpm eval:size` and `pnpm eval:perf`.

---

## 1. Current State of `quickjs-emscripten`

Glyphide locks `quickjs-emscripten-core@0.32.0` and `@jitl/quickjs-wasmfile-release-sync@0.32.0` in [packages/quickjs-engine/package.json](../../packages/quickjs-engine/package.json) and [pnpm-lock.yaml](../../pnpm-lock.yaml).

### Maintenance and Release Status

Primary sources: [justjake/quickjs-emscripten](https://github.com/justjake/quickjs-emscripten), [npm `quickjs-emscripten-core`](https://registry.npmjs.org/quickjs-emscripten-core), [npm `@jitl/quickjs-wasmfile-release-sync`](https://registry.npmjs.org/@jitl%2Fquickjs-wasmfile-release-sync), [npm `@jitl/quickjs-ng-wasmfile-release-sync`](https://registry.npmjs.org/@jitl%2Fquickjs-ng-wasmfile-release-sync).

- **Latest npm release:** `0.32.0` across all packages, published `2026-02-16` (10+ months before this audit).
- **Prior release cadence:** `0.31.0` shipped on `2024-09-07`, followed by 17 months of inactivity before the `2026-02-16` release burst.
- **Commits after `0.32.0`:** Only four commits landed on `main` (none published to npm). The last commit (`7b7af98e4e69`) landed on `2026-07-23`.
- **Vendored Bellard QuickJS in `0.32.0`:** Commit [`91e70175`](https://github.com/justjake/quickjs-emscripten/commit/91e701752ed38b495550e10b44c51aae27e7d92c) updated `vendor/quickjs/` to `bellard/quickjs` commit [`f1139494`](https://github.com/bellard/quickjs/commit/f1139494d18a2053630c5ed3384a42bb70db3c53) (`2025-12-22`). Although `VERSION` reads `2025-09-13`, the snapshot includes three months of later ES2025 and ES2026 commits.
- **Vendored QuickJS-NG in `0.32.0`:** Commit [`a858ac08`](https://github.com/justjake/quickjs-emscripten/commit/a858ac08090a1d0ebd1731f63e774662c4c62199) vendored [`quickjs-ng/quickjs v0.12.1`](https://github.com/quickjs-ng/quickjs/releases/tag/v0.12.1) (`2026-02-12`, commit `58bdcf0c`).
- **Stalled upgrade PRs:** Community PRs to update Bellard to `2026-06-04` ([PR #266](https://github.com/justjake/quickjs-emscripten/pull/266)) and QuickJS-NG to `v0.18.0` ([PR #287](https://github.com/justjake/quickjs-emscripten/pull/287)) remain unmerged.
- **Upstream C API breakage:** QuickJS-NG `v0.16.0` changed `JS_NewArrayBuffer` and `v0.18.0` changed `JSInterruptHandler` ([Issue #268](https://github.com/justjake/quickjs-emscripten/issues/268), [PR #287](https://github.com/justjake/quickjs-emscripten/pull/287)). Updating QuickJS-NG now breaks `c/interface.c` without glue changes.

### Known Unpatched Security Issues in `quickjs-emscripten@0.32.0`

- **Broken `setMemoryLimit` accounting ([Issue #271](https://github.com/justjake/quickjs-emscripten/issues/271)):** Large strings and TypedArrays fail to accumulate against `setMemoryLimit` in both Bellard and NG `0.32.0` builds. On NG under Emscripten, `malloc_usable_size` stays disabled so allocations over 512 bytes account as 0 bytes.
- **Bellard OOM use-after-free ([Issue #285](https://github.com/justjake/quickjs-emscripten/issues/285)):** A `build_backtrace` use-after-free on OOM (fixed upstream in `bellard/quickjs@cd97c2b`) is reachable from untrusted code under `setMemoryLimit`.
- **QuickJS-NG `v0.12.1` advisories ([Security Advisories](https://github.com/quickjs-ng/quickjs/security/advisories)):** Ten advisories shipped after `v0.12.1`, including critical RCE in `js_array_toReversed()` (`GHSA-m53g-qx47-3h38`, fixed in `v0.15.0`), high-severity use-after-free flaws (`GHSA-r6vf-p8wr-4vg9`, `GHSA-52gx-967m-hxp3`, `CVE-2026-3979`), and 32-bit integer overflows relevant to 32-bit WASM (`GHSA-jp52-chwg-2p9p`, `GHSA-9wv5-5cgr-grj6`).

---

## 2. Primary-Source Audit of `vercel-labs/quickjs-wasi`

Audited against [vercel-labs/quickjs-wasi](https://github.com/vercel-labs/quickjs-wasi) at commit `9ad509d829b4c502d324e461962a6c757b3a9e2b` (tag `quickjs-wasi@3.11.0`, `2026-12-25`) and [npm `quickjs-wasi@3.11.0`](https://registry.npmjs.org/quickjs-wasi).

### Project Maturity and Distribution

- **Age and velocity:** Created `2026-03-06`. Reached 204 commits, 197 stars, 21 forks, and 32 npm versions (`0.0.0` to `3.11.0`) in 9.5 months.
- **Bus factor:** `TooTallNate` authored 163 of 204 commits (80%). `github-actions[bot]` authored 30 commits, `vincentkoc` authored 6, and five others authored 1 commit each.
- **API churn:** Three major SemVer bumps (`1.x`, `2.x`, `3.x`) shipped in 9.5 months.
- **Packaging:** MIT license, zero runtime dependencies, SLSA v1 npm provenance, prebuilt `quickjs.wasm` and five `.so` extensions included in the `591.3 KiB` tarball (`1.43 MiB` unpacked). Consumers need no C toolchain.
- **Experimental boundaries:** Compact checkpoints (`experimental_prepareCheckpoint`, `README.md:469`, `src/index.ts:1722`) and the native `.so` dynamic linking ABI (`README.md:1048`) carry explicit experimental warnings.
- **Pinned engine:** Submodule `quickjs-ng` points to commit `d7215b0a` = [`v0.18.0`](https://github.com/quickjs-ng/quickjs/releases/tag/v0.18.0) (`2026-11-01`). The build applies `c/quickjs-ng-checkpoint.patch` for checkpoints and `js_reserve_stack` stack probes. It does not yet include `quickjs-ng v0.19.0` (`2026-12-23`, security fixes in `quickjs-ng/quickjs#1923`).

### Browser Dedicated Web Worker and CSP Compatibility

- **WASI model:** WASI Preview 1 (`wasm32-wasip1`, `-mexec-model=reactor`). Not WASI Preview 2.
- **Zero Node dependencies:** Uses only standard `WebAssembly` APIs and a bundled 149-line WASI shim (`src/wasi-shim.ts`). Contains zero `node:*` imports, zero `Buffer` references, and zero `window`/`document` assumptions.
- **Caller-controlled loading:** `QuickJS.create({ wasm })` accepts `BufferSource` or a pre-compiled `WebAssembly.Module`. Workers can use `WebAssembly.compileStreaming(fetch(wasmUrl))`, and Node Vitest tests can use `fs.readFile`.
- **WASM feature requirements:** Decoded from the `target_features` custom section of `3.11.0`: `mutable-globals`, `nontrapping-fptoint`, `bulk-memory`, `sign-ext`, `reference-types`, `multivalue`, `extended-const`, `bulk-memory-opt`, `call-indirect-overlong`. Requires Chrome 112+, Firefox 114+, or Safari 17+. Needs **no** JSPI, Asyncify, `SharedArrayBuffer`, COOP/COEP, WasmGC, or WASM threads.
- **Strict CSP compatibility:** Compatible with `script-src 'self' 'wasm-unsafe-eval'` in [apps/editor/vite.config.ts](../../apps/editor/vite.config.ts#L25-L35). Zero `eval()` or `new Function()` calls exist in `dist/index.js`.
- **Browser caveat (`Symbol.dispose`):** TypeScript compiles internal `using` statements into `__addDisposableResource` (`dist/index.js:18`). That helper throws `TypeError("Symbol.dispose is not defined.")` if the Worker lacks `Symbol.dispose`. The wrapper also calls `String.prototype.isWellFormed()` (Baseline 2024).

### Security and WASI Import Surface

Inspected directly from the binary Import Section of `package/quickjs.wasm` (`3.11.0`):

- **Total imports (12):** Six `env.*` host hooks (`host_call`, `host_interrupt`, `host_promise_rejection`, `host_module_normalize`, `host_module_load`, `host_get_timezone_offset`) and six `wasi_snapshot_preview1.*` calls (`clock_time_get`, `random_get`, `fd_write`, `fd_fdstat_get`, `fd_close`, `fd_seek`).
- **Absent capabilities:** Zero filesystem imports (`-DQJS_BUILD_LIBC=0`), zero environment variable or CLI argument imports, zero sockets, and zero QuickJS `std`/`os` modules.
- **Clock and RNG control:** `clock_time_get`, `random_get`, and `timezoneOffset` accept per-VM overrides.
- **Module blocking:** Dynamic `import()` fails by default when `moduleLoader` is omitted (`SEC-QJS-01`).
- **Intrinsics control:** The `Intrinsics` bitmask can disable `eval`/`Function` at the engine level if required.
- **Memory-limit enforcement:** Custom `JSMallocFunctions` with `malloc_usable_size` count `ArrayBuffer`s accurately and reserve `64 KiB` OOM headroom (`c/interface.c:331-431`). Guest code receives an uncatchable `InternalError: out of memory` while the VM stays usable.
- **Stack and trap safety:** `maxStackSize` (default `256 KiB`, max `512 KiB`) plus `js_reserve_stack` probes inside the `1 MiB` WASM stack turn deep recursion into a catchable `RangeError`. If a WASM trap still escapes, `guardExports()` disposes the VM ([PR #93](https://github.com/vercel-labs/quickjs-wasi/pull/93)).
- **Prototype-safe host boundary:** C helpers (`qjs_promise_then`, `qjs_get_bytes`, brand checks, own-property defines) bypass guest-mutable prototypes ([PR #84](https://github.com/vercel-labs/quickjs-wasi/pull/84), [PR #85](https://github.com/vercel-labs/quickjs-wasi/pull/85)).

---

## 3. ECMAScript Coverage Comparison

Verified from each engine's `test262.conf` and release notes as of `2026-12-26`:

| ECMAScript / Web Feature                                                                                 | Bellard `0.32.0` (Current) | NG `0.32.0` (`v0.12.1`) | `quickjs-wasi` `3.11.0` (`v0.18.0`) | Upstream `quickjs-ng` `v0.19.0` | Upstream `bellard` `master` |
| -------------------------------------------------------------------------------------------------------- | -------------------------- | ----------------------- | ----------------------------------- | ------------------------------- | --------------------------- |
| ES2023 (immutable Array, `findLast`, WeakMap symbols)                                                    | Yes                        | Yes                     | Yes                                 | Yes                             | Yes                         |
| ES2024 (`groupBy`, `withResolvers`, RAB/GSAB, `/v`)                                                      | Yes                        | Yes                     | Yes                                 | Yes                             | Yes                         |
| ES2025 (`Set` methods, `Iterator` helpers, `Promise.try`, `Float16Array`, `RegExp.escape`, JSON modules) | Yes                        | Yes                     | Yes                                 | Yes                             | Yes                         |
| ES2025 RegExp duplicate named groups & modifiers `(?ims:...)`                                            | **Yes**                    | **No** (regression)     | **Yes**                             | **Yes**                         | **Yes**                     |
| ES2026 (`Error.isError`, `Math.sumPrecise`, `Map`/`WeakMap` upsert, `Iterator.concat`)                   | Yes                        | Yes                     | Yes                                 | Yes                             | Yes                         |
| ES2026 `Array.fromAsync`                                                                                 | No                         | Yes                     | **Yes**                             | Yes                             | Yes                         |
| ES2026 `Uint8Array` base64 & hex (`fromBase64`/`toBase64`/`fromHex`/`toHex`)                             | No                         | No                      | **Yes**                             | Yes                             | Yes                         |
| ES2026 Explicit Resource Management (`using`, `await using`, `DisposableStack`)                          | No                         | No                      | **Yes**                             | Yes                             | Yes                         |
| ES2026 `JSON.rawJSON` / `JSON.isRawJSON`                                                                 | No                         | No                      | **Yes**                             | Yes                             | Yes                         |
| Stage 3 `Iterator.zip`/`zipKeyed`, `immutable-arraybuffer`, `import` text/bytes                          | No                         | Partial                 | **Yes**                             | Yes                             | Yes                         |
| `Temporal` (ES2026 / Stage 3)                                                                            | No                         | No                      | **No**                              | No                              | **Yes**                     |
| `Intl.*` (ECMA-402)                                                                                      | No                         | No                      | **No**                              | No                              | **Yes**                     |
| Built-in `DOMException`, `atob`/`btoa`, `performance.now()`                                              | No                         | Partial                 | **Yes**                             | Yes                             | No                          |

**Key takeaway:** Migrating to `quickjs-wasi` adds **ES2026** (`using`, `Uint8Array` base64/hex, `Array.fromAsync`, `JSON.rawJSON`, `Iterator.zip`) without regressing ES2025 RegExp features. It does **not** add `Temporal` or `Intl`, which exist only in upstream `bellard/quickjs` `master`.

---

## 4. Binary Size and Runtime Overhead Comparison

Measured directly from published npm tarballs (`gzip -9`):

| Package / Artifact                                                         | Raw Size    | Gzip-9 Size | Delta vs Current         |
| -------------------------------------------------------------------------- | ----------- | ----------- | ------------------------ |
| `@jitl/quickjs-wasmfile-release-sync@0.32.0` (`emscripten-module.wasm`)    | `491.3 KiB` | `226.1 KiB` | Baseline                 |
| `@jitl/quickjs-ng-wasmfile-release-sync@0.32.0` (`emscripten-module.wasm`) | `516.2 KiB` | `241.4 KiB` | `+15.3 KiB` (+6.8%)      |
| `quickjs-wasi@3.11.0` core (`quickjs.wasm`)                                | `660.9 KiB` | `295.7 KiB` | **`+69.6 KiB` (+30.8%)** |
| Optional `quickjs-wasi` `encoding.so` (`TextEncoder`/`TextDecoder`)        | `7.5 KiB`   | `4.0 KiB`   | `+4.0 KiB`               |
| Optional `quickjs-wasi` `headers.so` (`Headers`)                           | `9.9 KiB`   | `4.9 KiB`   | `+4.9 KiB`               |
| Optional `quickjs-wasi` `structured-clone.so` (`structuredClone`)          | `9.6 KiB`   | `4.5 KiB`   | `+4.5 KiB`               |
| Optional `quickjs-wasi` `crypto.so` (mbedTLS 4.0 WebCrypto)                | `128.6 KiB` | `60.7 KiB`  | `+60.7 KiB`              |
| Optional `quickjs-wasi` `url.so` (Ada C++ URL parser)                      | `228.7 KiB` | `116.6 KiB` | `+116.6 KiB`             |

**Impact on Glyphide:** QuickJS WASM loads lazily in a Dedicated Web Worker excluded from HTML preload and Workbox precache ([apps/editor/vite.config.ts](../../apps/editor/vite.config.ts#L126-L195)). As a result, `+69.6 KiB` gzip does not slow initial editor load. Loading `url.so` and `crypto.so` would add `+177.3 KiB` gzip needlessly because Glyphide's host bridges delegate `URL` and `crypto` to the browser Worker at near-zero bundle cost.

---

## 5. Glyphide Architecture and Security Mapping

The migration boundary stays strictly inside `packages/quickjs-engine` plus two Vite/Workbox patterns in `apps/editor/vite.config.ts`. All other workspace packages (`@glyphide/orchestrator`, `@glyphide/rpc-protocol`, `@glyphide/network-policy`, `@glyphide/url-migration`, `apps/editor` UI) stay unchanged.

### Codebase Impact Surface (`13,059` LOC total)

| File Group                                                                                                           | Lines    | Migration Impact                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------ |
| [packages/quickjs-engine/src/quickjs-adapter.ts](../../packages/quickjs-engine/src/quickjs-adapter.ts)               | `1,671`  | **Full rewrite** of VM lifecycle, handle calls, interrupts, timers, fetch, and console bridge                            |
| [packages/quickjs-engine/src/utility-host-bridges.ts](../../packages/quickjs-engine/src/utility-host-bridges.ts)     | `371`    | **Full rewrite** of 11 host bridge registrations (`ctx.newFunction` -> `vm.newFunction`)                                 |
| Guest preludes (`console-ast-builder.ts`, `web-apis-prelude.ts`, `fetch-apis-prelude.ts`, `utility-apis-prelude.ts`) | `3,895`  | **Minimal changes** (mostly reusable verbatim; align `DOMException`, `atob`/`btoa`, and optional `onUnhandledRejection`) |
| Worker, factory, types (`quickjs-worker.ts`, `worker-factory.ts`, `types.ts`)                                        | `153`    | **Small update** (add `Symbol.dispose` guard and Vite `?url` WASM import)                                                |
| Unit, integration, security tests (`quickjs-adapter.spec.ts`, `packages/integration-tests`, `e2e/security.spec.ts`)  | `6,969+` | **Keep as regression oracle** (adjust only error wording assertions where QuickJS-NG differs from Bellard)               |

### Capability and Security Invariant Mapping

| Glyphide Requirement / Invariant                   | Current `quickjs-emscripten` Mechanism                                          | `quickjs-wasi` Equivalent and Gap Notes                                                                                                                                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SEC-QJS-01` (No host APIs, no dynamic `import()`) | Isolated WASM memory, no module loader                                          | Exact match. Zero host globals, zero FS/network WASI imports, `import()` blocked when `moduleLoader` is omitted.                                                                                                  |
| `SEC-QJS-02` (Prototype-pollution resilience)      | Primordial-safe preludes + `ctx.newObject(ctx.null)` for host payloads          | **Gap:** `quickjs-wasi` lacks `newObjectProto(null)`. **Fix:** Capture `Object.create` in the prelude and call `vm.callFunction(objectCreate, vm.null, vm.null)` or pass serialized payloads.                     |
| `SEC-QJS-03` (Numeric limits, OOM/throw recovery)  | `setMemoryLimit`, `setInterruptHandler`, `resolveNextConfig`                    | **Upgrade:** Accurate `malloc_usable_size` accounting + `64 KiB` OOM headroom + `maxStackSize` probes + `guardExports()` trap disposal.                                                                           |
| `SEC-NET-01..05` (Hardened `fetch` policy)         | `@glyphide/network-policy` in adapter + `ctx.newPromise()` + `ArrayBuffer` copy | Exact match via `vm.newPromise()`, `handle.toUint8Array()`, `vm.newArrayBuffer()`.                                                                                                                                |
| Await-until-idle execution (ADR 0001)              | `setInterruptHandler` re-armed per run/callback + `executePendingJobs()`        | **Minor difference:** Pass `interruptHandler` closure in `QuickJS.create()` reading mutable `#activeDeadlineMs` and `#isInterruptArmed` state. `vm.hasPendingJob()` and `vm.executePendingJobs()` match directly. |
| Console primitive fast path                        | `ctx.newFunction` + `ctx.getString`/`ctx.getNumber`                             | Exact match via `vm.newFunction` + `handle.getString()`/`handle.getNumber()`. WTF-8 lossless strings remove null-byte workarounds.                                                                                |
| `ENGINE.RESET` context reset                       | Dispose `QuickJSContext`, create new context, re-eval 3,895 lines of prelude JS | **Upgrade opportunity:** Snapshot post-prelude VM once (`vm.snapshot()`) at `INIT` and call `QuickJS.restore(baseSnapshot)` + re-register host callbacks on `Reset`. Avoids re-parsing preludes.                  |
| Unhandled promise rejections                       | `TrackedPromise` wrapper in `web-apis-prelude.ts`                               | Native `onUnhandledRejection` option (`JS_SetHostPromiseRejectionTracker`) exists and can later replace `TrackedPromise` monkey-patching.                                                                         |
| Error message compatibility                        | Bellard: `SyntaxError: stack overflow`, `'x' is not defined`                    | QuickJS-NG: `RangeError: Maximum call stack size exceeded`, `x is not defined`. Review tests expecting Bellard wording.                                                                                           |
| Unique host callback names                         | `ctx.newFunction` allows duplicate names                                        | `vm.newFunction(name, fn)` throws on duplicate names per VM. Glyphide's `__glyphide_*__` names are already unique.                                                                                                |

---

## 6. Strategic Options Comparison

| Criterion                      | Option A: Stay on Bellard `0.32.0`                 | Option B: Switch to NG `0.32.0` | Option C: Migrate to `quickjs-wasi` (Core Only)       | Option D: Self-Build Forked Emscripten WASM           |
| ------------------------------ | -------------------------------------------------- | ------------------------------- | ----------------------------------------------------- | ----------------------------------------------------- |
| ECMAScript Coverage            | ES2025 + partial ES2026                            | Regresses ES2025 RegExp         | **Full ES2025 + major ES2026**                        | Full ES2026 (+ `Temporal`/`Intl` on Bellard `master`) |
| Sandbox Memory-Limit Integrity | Broken on large allocs (`#271`) + OOM UAF (`#285`) | Broken (`#271`) + 10+ NG CVEs   | **Accurate accounting + OOM headroom + stack probes** | Depends on own C glue maintenance                     |
| WASM Gzip Size                 | `226.1 KiB`                                        | `241.4 KiB`                     | `295.7 KiB` (`+69.6 KiB`)                             | `~240 to 300 KiB` (larger if `Intl`/`Temporal`)       |
| Migration Effort               | `0` days                                           | `< 0.5` days                    | **3 to 5 days**                                       | 4 to 7 days + ongoing CI/C maintenance                |
| Long-Term Maintenance Risk     | High (stalled upstream)                            | High (stalled + vulnerable)     | Medium (`vercel-labs`, single maintainer, fast churn) | High (team owns Emscripten + C ABI updates)           |
| Recommendation                 | Short-term baseline only                           | **Reject**                      | **Recommended** (after `v0.19.0` sync)                | Consider only if `Temporal`/`Intl` become required    |

---

## 7. Risks and Concrete Mitigation Checklist

### Before Starting (Gate 1)

1. **Wait for `quickjs-ng v0.19.0` sync:** `quickjs-wasi@3.11.0` pins `v0.18.0`, missing security fixes in `v0.19.0` (`2026-12-23`). Pin exact versions (`"quickjs-wasi": "3.12.x"`) to avoid surprise major or ABI shifts.
2. **Confirm `Temporal` and `Intl` scope:** Confirm Glyphide does not need `Temporal` or `Intl` now, because `quickjs-ng` skips both.

### During Migration (Gate 2)

1. **Guard `Symbol.dispose` before import:** Add a Worker-side shim (`Symbol.dispose ??= Symbol("Symbol.dispose")`) before importing `quickjs-wasi` so older Safari/WebKit browsers do not throw at load.
2. **Preserve null-prototype payloads (`SEC-QJS-02`):** Do not pass `vm.newObject()` payloads across `fetch` or `encodeInto` bridges. Capture `Object.create` in the prelude to create null-prototype objects from the host.
3. **Skip heavy `.so` extensions in Phase 1:** Do not bundle `url.so` (`+116.6 KiB` gz) or `crypto.so` (`+60.7 KiB` gz). Keep Glyphide's native browser-bridged `URL`, `TextEncoder`/`TextDecoder`, and `crypto` implementations. Re-evaluate `structured-clone.so` (`+4.5 KiB` gz) later.
4. **Update Vite and Vitest WASM loading:** Update `LAZY_ENGINE_CHUNK_REGEX` and `workbox.globIgnores` in [apps/editor/vite.config.ts](../../apps/editor/vite.config.ts) to exclude `quickjs-wasi` WASM assets from precache. Verify both browser `WebAssembly.compileStreaming` and Node Vitest `fs.readFile` loaders.
5. **Run all verification gates:** Pass `pnpm typecheck`, `pnpm lint`, `pnpm test` (Tier 1 + Tier 2 security), `pnpm test:e2e:security` (Tier 3 Chromium Worker + CSP), `pnpm eval:size`, and `pnpm eval:perf` (comparing `ENGINE.RESET` with and without `vm.snapshot()`).

---

## Primary Sources

- `vercel-labs/quickjs-wasi` repository (`HEAD` `9ad509d8`, `quickjs-wasi@3.11.0`): https://github.com/vercel-labs/quickjs-wasi
- `quickjs-wasi` npm registry metadata: https://registry.npmjs.org/quickjs-wasi
- `justjake/quickjs-emscripten` repository: https://github.com/justjake/quickjs-emscripten
- `quickjs-emscripten` `setMemoryLimit` bug: https://github.com/justjake/quickjs-emscripten/issues/271
- `quickjs-emscripten` Bellard OOM UAF: https://github.com/justjake/quickjs-emscripten/issues/285
- `quickjs-emscripten` QuickJS-NG `v0.16.0` build break: https://github.com/justjake/quickjs-emscripten/issues/268
- `quickjs-emscripten` unmerged upgrade PRs: https://github.com/justjake/quickjs-emscripten/pull/266 and https://github.com/justjake/quickjs-emscripten/pull/287
- `quickjs-ng/quickjs` releases (`v0.12.1`, `v0.18.0`, `v0.19.0`) and advisories: https://github.com/quickjs-ng/quickjs/releases and https://github.com/quickjs-ng/quickjs/security/advisories
- `bellard/quickjs` `test262.conf` (`master`): https://raw.githubusercontent.com/bellard/quickjs/master/test262.conf
- Glyphide threat model: [docs/security/threat-model.md](../security/threat-model.md)
- Glyphide QuickJS ADRs: [ADR 0001](../adr/0001-quickjs-await-until-idle-execution.md), [ADR 0002](../adr/0002-quickjs-fetch-network-policy.md), [ADR 0004](../adr/0004-engine-security-boundaries-and-network-policy.md)
