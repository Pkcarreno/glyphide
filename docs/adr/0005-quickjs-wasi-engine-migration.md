---
status: accepted
---

# Migrate QuickJS Engine from `quickjs-emscripten` to `vercel-labs/quickjs-wasi`

`@glyphide/quickjs-engine` replaces `quickjs-emscripten-core` and `@jitl/quickjs-wasmfile-release-sync` with `quickjs-wasi` (core `quickjs.wasm` only, pinned to exact version `3.11.0`), adopts QuickJS-NG built-in `DOMException`, `atob`/`btoa`, `performance`, and native `onUnhandledRejection`, and preserves all existing Host Bridges, security invariants, and JSON-RPC contracts.

## Context

Glyphide executes untrusted JavaScript inside a browser Dedicated Web Worker using `@glyphide/quickjs-engine`. The current dependency (`quickjs-emscripten-core@0.32.0` + `@jitl/quickjs-wasmfile-release-sync@0.32.0`) exposes three long-term risks documented in [docs/research/quickjs-wasi-migration-evaluation.md](../research/quickjs-wasi-migration-evaluation.md):

1. **Stalled upstream wrapper.** `justjake/quickjs-emscripten` shipped `0.32.0` on `2026-02-16` after a 17-month gap, with zero npm releases since and zero commits since `2026-07-23`. Community upgrade PRs for Bellard QuickJS (`#266`) and QuickJS-NG (`#287`) stay unmerged.
2. **Unpatched sandbox memory defects.** Both `0.32.0` variants fail to accumulate large strings and TypedArrays against `setMemoryLimit` (`#271`). Bellard `0.32.0` also carries an Out-of-Memory (OOM) use-after-free in `build_backtrace` (`#285`).
3. **ECMAScript 2026 lag without a safe in-family upgrade.** Switching to `@jitl/quickjs-ng-wasmfile-release-sync@0.32.0` (`v0.12.1`) loses ES2025 RegExp duplicate named groups and modifiers, misses ES2026 features (`using`, `Uint8Array` base64/hex, `JSON.rawJSON`), and inherits 10 post-`v0.12.1` QuickJS-NG security advisories.

## Decision

Adopt `vercel-labs/quickjs-wasi` as the WebAssembly QuickJS runtime inside `@glyphide/quickjs-engine` under six explicit architectural rules:

1. **Use core `quickjs.wasm` only and pin an exact version.** Depend on `"quickjs-wasi": "3.11.0"` (no caret range) and omit all dynamically linked `.so` extensions (`url.so`, `crypto.so`, `headers.so`, `encoding.so`, `structured-clone.so`) because their dynamic linking ABI stays experimental and `url.so`/`crypto.so` add `+177.3 KiB` gzip needlessly. Keep Glyphide's browser-backed Host Bridges and preludes for `URL`, `URLSearchParams`, `TextEncoder`/`TextDecoder`, `crypto`, `structuredClone`, `Headers`, `fetch`, and `console`.
2. **Adopt QuickJS-NG core built-ins to reduce custom maintenance.** Keep `Intrinsics.ALL` enabled so QuickJS-NG supplies native `DOMException`, `atob`/`btoa`, and `performance` (`performance.now()` and `performance.timeOrigin`) at zero extra WASM byte cost. Supply a 10-line `wasi.clock_time_get` override for `CLOCK_MONOTONIC` (using host `performance.timeOrigin + performance.now()`) and a 4-line `arguments.length < 1` `TypeError` guard around native `atob`/`btoa` for WebIDL parity. Adopt native `QuickJSOptions.onUnhandledRejection` with a host-side pending map flushed at microtask drain, deleting the `TrackedPromise` wrapper from `web-apis-prelude.ts`.
3. **Preserve `SEC-QJS-01..03` and `SEC-NET-01..05` without regression.** Capture `Object.create` in the prelude (`createNullObject` hook) and combine it with `vm.defineProp(...)` for the three host-to-guest payload objects so `SEC-QJS-02` null-prototype isolation stays intact. Keep `maxStackSize` at its internal `256 KiB` default and host `timezoneOffset` default. Keep dynamic `import()` blocked by omitting `moduleLoader`.
4. **Reuse a compiled `WebAssembly.Module` across `INIT` and `Reset`.** Isolate dual-environment WASM loading (Worker `WebAssembly.compileStreaming` with `arrayBuffer()` fallback, plus Node file reading for Vitest) inside an internal `wasm-loader.ts` module that caches one `Promise<WebAssembly.Module>`. Call `QuickJS.create()` on `ENGINE.RESET` in Phase 1 and defer `vm.snapshot()`/`QuickJS.restore()` unless `pnpm eval:perf` shows a reset regression.
5. **Guard `Symbol.dispose` before import.** Install a minimal `Symbol.dispose ??= Symbol("Symbol.dispose")` guard before importing `quickjs-wasi` so older WebKit/Safari Workers do not throw during module evaluation.
6. **Adjust lazy WASM bundle budgets intentionally.** Update `apps/editor/vite.config.ts` and `apps/editor/.size-limit.json` for the `quickjs-*.wasm` asset glob and its measured Brotli size (`~260–280 kB`), keeping QuickJS WASM excluded from initial HTML preload and Workbox precache.

## Considered Options

- **Stay on `@jitl/quickjs-wasmfile-release-sync@0.32.0`:** Rejected because `quickjs-emscripten` maintenance stalled, `setMemoryLimit` accounting stays broken on large allocations, and Bellard `0.32.0` carries an unpatched OOM use-after-free.
- **Switch to `@jitl/quickjs-ng-wasmfile-release-sync@0.32.0`:** Rejected because it regresses ES2025 RegExp features, adds WASM size, keeps broken `setMemoryLimit`, and exposes 10+ unpatched QuickJS-NG security advisories.
- **Load `quickjs-wasi` `.so` extensions (`url.so`, `crypto.so`, `headers.so`, `encoding.so`, `structured-clone.so`):** Rejected for Phase 1 because the dynamic linking ABI is experimental and browser-backed Host Bridges avoid `+177.3 KiB` gzip bloat from `url.so` and `crypto.so`.
- **Self-build a forked Emscripten WASM binary from upstream `bellard/quickjs` or `quickjs-ng`:** Rejected because Glyphide would own a C/Emscripten build pipeline and ongoing C glue patches for upstream ABI changes.

## Consequences

- JavaScript playground code gains ES2026 features (`using`, `await using`, `DisposableStack`, `Uint8Array` base64/hex, `Array.fromAsync`, `JSON.rawJSON`, `Iterator.zip`) without losing ES2025 RegExp support.
- Memory-limit enforcement becomes accurate for large strings and `ArrayBuffer`s with `64 KiB` OOM headroom, plus `maxStackSize` WASM stack probes and automatic VM disposal on escaped traps.
- Custom prelude and bridge code drops by ~360 lines (`DOMException`, `performance`, `atob`/`btoa` bridges, and `TrackedPromise`), while public exports of `@glyphide/quickjs-engine` stay unchanged.
- Lazy QuickJS WASM download grows by `+69.6 KiB` gzip (`226.1 KiB` to `295.7 KiB`) with zero impact on initial editor shell load.
- The `Engine Workers JS` Brotli budget rises from `54 kB` to `72 kB` (measured `68.15 kB`) because `quickjs-wasi` consolidates its JS runtime wrapper into `quickjs-worker-*.js` rather than splitting Emscripten chunks (`ffi-*.js`, `module-*.js`, `emscripten-module-*.js`) outside the worker glob.
- Glyphide depends on a young `vercel-labs` package (`quickjs-wasi`); exact version pinning and the three-tier verification suite mitigate upstream churn. When `quickjs-wasi` pulls in `quickjs-ng v0.19.0`, Glyphide upgrades with a single version bump.
- `Temporal` and `Intl` remain unsupported until upstream `quickjs-ng` implements them.
