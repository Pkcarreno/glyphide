# 12: QuickJS Standard Web Utility Host Bridges (`URL`, `TextEncoder`/`TextDecoder`, `atob`/`btoa`, `performance`, `crypto`, `structuredClone`)

**What to build:**
Add the remaining standard Web utility Host Bridges and guest utilities to `@glyphide/quickjs-engine`: `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `atob`, `btoa`, `performance`, `crypto`, and `structuredClone`. Marshal only primitive values and copied byte arrays across the WASM boundary so guest code never receives host object references. Connect `URL` instances with `fetch(url)` and check the final `Engine Workers JS` Brotli bundle size via `pnpm eval:size`.

**Blocked by:**

- 11: QuickJS Hardened `fetch` Host Bridge, `Headers`, `Response`, `AbortController`, and Network Policy (#351)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/352

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/348

**Status:** completed (https://github.com/Pkcarreno/glyphide/pull/358)

- [x] Expose `URL` and `URLSearchParams` globally after `INIT` and `Reset`, with live sync between `url.search` and `url.searchParams`, `URL.canParse()`, iteration support, and direct compatibility with `fetch(new URL(...))`.
- [x] Expose `TextEncoder` (`encoding`, `encode()`, `encodeInto()`) and `TextDecoder` (`encoding`, `fatal`, `ignoreBOM`, `decode()`) working with `Uint8Array` and `ArrayBuffer`.
- [x] Expose `atob` and `btoa` throwing `DOMException(..., "InvalidCharacterError")` on invalid input.
- [x] Expose `performance.now()` returning sub-millisecond elapsed time relative to context start (without leaking the raw Worker clock origin) and `performance.timeOrigin` anchored at context creation.
- [x] Expose `crypto.randomUUID()` and `crypto.getRandomValues(typedArray)` enforcing integer typed array checks and the 65,536-byte quota (`QuotaExceededError`), while keeping `crypto.subtle` undefined.
- [x] Expose cycle-safe `structuredClone(value)` supporting primitives, plain objects, arrays, `Map`, `Set`, `Date`, `RegExp`, `ArrayBuffer`, `DataView`, typed arrays, and `Error`, and throwing `DOMException(..., "DataCloneError")` on functions and symbols.
- [x] Delete all internal Host Bridge bindings from `globalThis` and keep all sandbox isolation probes green.
- [x] Add adapter unit tests verifying every utility and error path through the JSON-RPC seam.
- [x] Measure `pnpm eval:size` (updating the `Engine Workers JS` budget only if needed), and verify `pnpm typecheck`, `pnpm test`, and `pnpm lint` pass with zero regressions.
