# 14: Extend QuickJS Default Starter Script with New Web APIs and Async Timers

**What to build:**
Extend the QuickJS default starter script in the editor. Every new project will work as live documentation and show the new QuickJS runtime APIs beside the console tour.

Keep default execution fast and offline-safe. Cover timers (`setTimeout`, `clearTimeout`, short self-clearing `setInterval` and `clearInterval`, `queueMicrotask`). Cover new console behaviors (`console.dir`, invalid `Date`, non-finite numbers in collections). Cover standard Web utilities (`URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `btoa`, `atob`, `performance.now`, `crypto.randomUUID`, `crypto.getRandomValues`, `structuredClone`). Cover offline HTTP primitives (`Headers`, `Response`, `AbortController`, `AbortSignal`). Add a commented-out `fetch` and `AbortSignal.timeout` snippet for online use.

**Blocked by:**

- 09: QuickJS Await-Until-Idle Lifecycle, Timers, and Uncaught Async Errors (#349, completed)
- 10: QuickJS Console AST Fixes (`Invalid Date`, Non-Finite Numbers, `console.dir`) (#350, completed)
- 11: QuickJS Hardened `fetch` Host Bridge, `Headers`, `Response`, `AbortController`, and Network Policy (#351, completed)
- 12: QuickJS Standard Web Utility Host Bridges (`URL`, `TextEncoder`/`TextDecoder`, `atob`/`btoa`, `performance`, `crypto`, `structuredClone`) (#352, completed)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/360

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/348

**Status:** completed (https://github.com/Pkcarreno/glyphide/pull/361)

- [x] Add commented sections for `console.dir`, `new Date("invalid")`, and non-finite numbers in collections.
- [x] Add sections for `queueMicrotask`, `setTimeout` and `clearTimeout` with extra arguments, and a short self-clearing `setInterval` and `clearInterval`.
- [x] Add sections for `URL` and `URLSearchParams`, `TextEncoder` and `TextDecoder`, `btoa` and `atob`, `performance.now`, `crypto`, and circular `structuredClone`.
- [x] Add sections for `Headers`, `Response`, `AbortController`, and `AbortSignal`.
- [x] Add a commented-out `fetch` and `AbortSignal.timeout` example with no live network calls, keeping offline PWA behavior intact.
- [x] Keep timer delays short (total async wait under 100 ms) to avoid performance regressions.
- [x] Keep `"Circular Object:"` output, stay under the 8,000-character URL limit, and avoid `throw new Error`, `100000+` loops, and `new Proxy`.
- [x] Update unit tests to assert coverage of the new sections. Run the starter script in QuickJS and confirm zero errors and expected output.
- [x] Run the Playwright default-execution smoke test and confirm zero browser console, page, or network errors.
- [x] `pnpm typecheck`, `pnpm test`, and `pnpm lint` pass with zero regressions.
