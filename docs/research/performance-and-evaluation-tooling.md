# Evaluation: Performance and Quality Tooling for Glyphide

## Executive Summary

**Verdict: Adopt a four-part evaluation stack built on Playwright, `chrome-devtools-mcp`, Vitest Bench, and `@size-limit/file`.** Pair these tools with custom User Timing marks, `@axe-core/playwright`, `fast-check`, and DevTools for Rolldown (`@vitejs/devtools-rolldown`). Skip `google/tachometer`, `rustwasm/twiggy`, and `coi-serviceworker`.

Glyphide runs all current tests in `happy-dom` or Node.js. This setup misses browser-only bugs, WebAssembly (WASM) startup latency, Web Worker lifecycles, layout thrashing, Service Worker (SW) caching hazards, and memory leaks. Adding structured, machine-readable telemetry gives both developers and Artificial Intelligence (AI) coding agents an objective baseline before and after every edit.

This report ties every tool recommendation to verified Glyphide source files and primary technical documentation:

- Glyphide codebase: `apps/editor`, `@glyphide/orchestrator`, `@glyphide/quickjs-engine`, `@glyphide/micropython-engine`, `@glyphide/rpc-protocol`, `@glyphide/url-migration`, `@glyphide/integration-tests`, and `.github/workflows`
- Official tool documentation and repositories: Playwright, Chrome DevTools Model Context Protocol (`chrome-devtools-mcp`), Playwright MCP (`@playwright/mcp`), Vitest 5, Vite 8 / Rolldown, Lighthouse, `web-vitals`, `ai/size-limit`, Meta `memlab`, `@axe-core/playwright`, `fast-check`, and World Wide Web Consortium (W3C) / MDN specifications

---

## 1. Current Blind Spots in Glyphide

Every Vitest configuration in the monorepo runs in `happy-dom` or Node.js (`apps/editor/vitest.config.ts:8`, `packages/integration-tests/vitest.config.ts:5`, `packages/orchestrator/vitest.config.ts:5`, `packages/url-migration/vitest.config.ts:8`). Continuous Integration (CI) runs only `ultracite`, `tsc`, and Vitest (`.github/workflows/precheck.yml:8-43`). Zero tests run in a real browser engine.

Inspection of the current codebase reveals seven concrete blind spots that unit tests cannot detect:

| Blind Spot                                      | Affected Glyphide Code                                                                                                                                                                                                                                                        | Risk Invisible to `happy-dom` / Node.js                                                                                                                                                                                                                                                                      |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Synchronous typing hot path**                 | `apps/editor/src/components/atoms/CodeField/CodeField.tsx:91-93,163-186`, `apps/editor/src/core/commands.ts:130-131`, `apps/editor/src/core/models/session.ts:242-254`, `apps/editor/src/core/adapters/url-persistence.ts:85-97`, `packages/url-migration/src/codec.ts:25-30` | Every keystroke runs two full `doc.toString()` calls, synchronous `fflate.deflateSync`, and `window.history.replaceState`. On large buffers, this blocks Interaction to Next Paint (INP). In WebKit/Safari, exceeding 100 `replaceState` calls in 10 seconds throws a `SecurityError`.                       |
| **Call-stack overflow on large share payloads** | `packages/url-migration/src/codec.ts:28`                                                                                                                                                                                                                                      | `String.fromCharCode(...compressed)` spreads the compressed byte array onto the JavaScript argument stack. Large payloads exceed engine argument limits and throw `RangeError`.                                                                                                                              |
| **High-frequency output rendering and reflow**  | `apps/editor/src/core/models/output.ts:106-114`, `apps/editor/src/components/organisms/ConsolePane.tsx:88-98`, `apps/editor/src/components/atoms/VirtualList.tsx:51-58,113-149`                                                                                               | `flush()` copies up to 5,000 entries every animation frame via `[...committedEntries, ...toAdd]`. `VirtualList` allocates a new `Float64Array` and `Set` on each flush. `VirtualRow` reads `element.offsetHeight` inside `onSettled`, which can force synchronous layout. `happy-dom` stubs layout geometry. |
| **WASM cold start and MicroPython reset cost**  | `packages/quickjs-engine/src/quickjs-adapter.ts:142,252-278`, `packages/micropython-engine/src/micropython-adapter.ts:14,147-174,251-282`                                                                                                                                     | QuickJS reuses its WASM runtime across resets. MicroPython calls `loadMicroPython` again inside `#handleReset`, reallocating a 50 MB WASM heap on every code run. Node tests do not measure browser WASM fetch, compile, and worker instantiation latency.                                                   |
| **Silent worker load failures**                 | `packages/orchestrator/src/worker-transport.ts:20-28`, `packages/orchestrator/src/orchestrator.ts:452-465`                                                                                                                                                                    | `WorkerTransport` attaches `worker.onmessage`, but does not attach `worker.onerror` or `worker.onmessageerror`. If a worker module or `.wasm` URL fails to load in production, `EngineOrchestrator` hangs until the 30-second timeout fires.                                                                 |
| **Workbox SW stale asset risk**                 | `apps/editor/vite.config.ts:98-125`, `apps/editor/src/core/pwa-registration.tsx:32-44`                                                                                                                                                                                        | `vite-plugin-pwa` configures `CacheFirst` for `/\.(?:wasm                                                                                                                                                                                                                                                    | js  | wasm\.map)$/u`with a 30-day expiry. Any unhashed worker or`.wasm`asset can serve stale binaries across deploys.`happy-dom` does not execute Service Workers. |
| **Bundle drift and memory leaks**               | `apps/editor/vite.config.ts:63-70`, `apps/editor/src/core/models/engine.ts:227-260`, `.github/workflows/release-and-deploy.yml:26-83`                                                                                                                                         | No CI check tracks initial shell size, chunk splitting, or WASM binary size. No soak test measures detached DOM nodes, CodeMirror view cleanup, or WASM memory retention across repeated engine switches.                                                                                                    |

---

## 2. Real-Browser Testing, Instrumentation, and AI Agent Tools

### 2.1 Playwright (`@playwright/test`)

Playwright runs tests against real Chromium, Firefox, and WebKit engines over built production assets (`vite preview`). It executes real ES-module Web Workers, real WebAssembly streaming compilation, real CodeMirror layout, and real Workbox Service Workers ([Playwright Docs](https://playwright.dev/docs/intro)).

For performance and telemetry, Playwright exposes three capabilities that Glyphide needs:

1. **Direct Chrome DevTools Protocol (CDP) sessions.** Calling `await page.context().newCDPSession(page)` gives direct access to Chromium CDP domains ([Playwright CDPSession](https://playwright.dev/docs/api/class-cdpsession)). A test can call `Performance.getMetrics`, `Tracing.start`, `HeapProfiler.collectGarbage`, `HeapProfiler.takeHeapSnapshot`, and `Emulation.setCPUThrottlingRate` ([Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/)).
2. **Runtime lifecycle and error traps.** Playwright emits `page.on("worker")` for Web Worker creation and termination, `page.on("console")` for browser logs, `page.on("pageerror")` for uncaught exceptions, and `page.on("requestfailed")` for broken asset fetches ([Playwright Workers](https://playwright.dev/docs/api/class-worker), [Playwright Page](https://playwright.dev/docs/api/class-page)).
3. **Machine-readable output.** The built-in `json` reporter writes structured test results, timings, and custom attachments to disk so an AI agent can parse them without scraping terminal logs ([Playwright Reporters](https://playwright.dev/docs/test-reporters#json-reporter)).

### 2.2 Chrome DevTools MCP vs Playwright MCP

AI coding agents can inspect a live running Glyphide instance through Model Context Protocol (MCP) servers. Two official first-party servers lead the ecosystem: [`ChromeDevTools/chrome-devtools-mcp`](https://github.com/ChromeDevTools/chrome-devtools-mcp) from Google and [`microsoft/playwright-mcp`](https://github.com/microsoft/playwright-mcp) from Microsoft.

| Dimension                 | `chrome-devtools-mcp` (Google)                                                                                                                                          | `@playwright/mcp` (Microsoft)                                                                                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Primary focus**         | Performance profiling, network forensics, memory debugging, and DevTools diagnostics in Chrome                                                                          | Cross-browser UI automation and verification via structured accessibility snapshots                                                                                       |
| **Performance traces**    | Native `performance_start_trace`, `performance_stop_trace`, and `performance_analyze_insight` (Core Web Vitals, Long Tasks, layout shifts, render-blocking resources)   | Optional `--caps=devtools` unlocks `browser_start_tracing` and `browser_stop_tracing` for Playwright Trace Viewer artifacts, without structured DevTools insight analysis |
| **Memory and heap tools** | `take_heapsnapshot` by default. Starting with `--memoryDebugging=true` adds `compare_heapsnapshots`, `get_heapsnapshot_summary`, and `get_heapsnapshot_retaining_paths` | No built-in heap snapshot diffing or retaining-path tools                                                                                                                 |
| **Audits**                | Built-in `lighthouse_audit` for accessibility, SEO, and best practices. Note: this tool excludes performance and directs agents to `performance_start_trace`            | No built-in Lighthouse tool                                                                                                                                               |
| **Browser engines**       | Chrome / Chromium only                                                                                                                                                  | Chromium, Firefox, and WebKit                                                                                                                                             |
| **DOM interaction model** | Element snapshots, click, type, network inspection, source-mapped console logs                                                                                          | Compact accessibility tree refs (`browser_snapshot`), low token overhead                                                                                                  |

**Recommendation for Glyphide:** Use **`chrome-devtools-mcp`** (with `--memoryDebugging=true`) as the primary interactive profiling tool for the AI coding agent. Use **Playwright (`@playwright/test`)** scripts, not an interactive MCP session, for repeatable before/after benchmarks and CI gates. Add **`@playwright/mcp`** only when an agent needs interactive WebKit or Firefox debugging, such as reproducing Safari `history.replaceState` throttling.

### 2.3 Vitest 5 Browser Mode (`@vitest/browser-playwright`)

Glyphide already uses Vitest `5.1.2` (`apps/editor/package.json:49`). Starting in Vitest 4 and continuing in Vitest 5, Browser Mode exited experimental status and moved providers into standalone packages such as `@vitest/browser-playwright` ([Vitest Browser Mode Guide](https://vitest.dev/guide/browser/)).

```ts
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    browser: {
      enabled: true,
      headless: true,
      instances: [{ browser: "chromium" }],
      provider: playwright(),
    },
  },
});
```

Note that Vitest ignores Playwright `launchOptions.headless` and requires `test.browser.headless` ([Vitest Playwright Provider](https://vitest.dev/config/browser/playwright)).

**Where Vitest Browser Mode fits vs full Playwright End-to-End (E2E):**

- **Use Vitest Browser Mode** for component and package tests that need real browser APIs without full-app bootstrapping. Ideal targets in Glyphide include `VirtualList.tsx` (real `ResizeObserver` and scroll height), `CodeField.tsx` (real CodeMirror 6 DOM measurement), and `QuickJSEngineAdapter` / `MicropythonEngineAdapter` running inside real browser Web Workers.
- **Use full Playwright E2E** to test the built `apps/editor/dist` bundle served over HTTP, Workbox Service Worker registration and offline reload, end-to-end user journeys, Core Web Vitals, CDP memory soak runs, and `@axe-core/playwright` accessibility scans.

Vitest Browser Mode is optional in Phase 1. Full Playwright E2E covers more blind spots immediately and validates the actual production build.

---

## 3. Runtime Performance Telemetry and Synthetic Auditing

### 3.1 Web Platform APIs

Standard browser performance APIs give deterministic, zero-dependency instrumentation that works identically in local profiling, Playwright benchmarks, and `chrome-devtools-mcp` traces.

1. **User Timing API (`performance.mark` and `performance.measure`).** Marks appear inside Chrome DevTools flamegraphs, Playwright CDP traces, and `performance.getEntriesByType("measure")` ([MDN User Timing API](https://developer.mozilla.org/en-US/docs/Web/API/Performance_API/User_timing)). Adding lightweight marks behind a non-blocking helper costs microseconds and gives an agent exact phase timings.
2. **Long Animation Frames (LoAF) API (`PerformanceLongAnimationFrameTiming`).** LoAF reports any rendering frame over 50 ms along with `blockingDuration` and a `scripts` array naming the exact script URL, function name, and invoker type ([MDN PerformanceLongAnimationFrameTiming](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceLongAnimationFrameTiming), [W3C Long Animation Frames Spec](https://w3c.github.io/long-animation-frames/)). Support is Chromium 123+ only, and Firefox and Safari do not support it ([Can I Use LoAF](https://caniuse.com/mdn-api_performancelonganimationframetiming)). In Glyphide, Chromium LoAF directly identifies whether slow frames come from CodeMirror keystroke handlers, `fflate.deflateSync`, or `VirtualList` layout flushes.
3. **`web-vitals` Attribution Build (v4 / v5).** The `web-vitals/attribution` entry measures Largest Contentful Paint (LCP), Interaction to Next Paint (INP), Cumulative Layout Shift (CLS), First Contentful Paint (FCP), and Time to First Byte (TTFB) ([GoogleChrome/web-vitals](https://github.com/GoogleChrome/web-vitals)). For INP, `metric.attribution.longAnimationFramesEntries` attaches the intersecting LoAF entries directly to the slow user interaction ([Chrome Developers INP Attribution](https://developer.chrome.com/docs/web-platform/long-animation-frames)).
4. **Resource Timing API (`PerformanceResourceTiming`).** Inspecting `performance.getEntriesByType("resource")` reports exact fetch duration, `transferSize`, and `decodedBodySize` for `.wasm` binaries, worker `.mjs` bundles, and `@fontsource` files ([MDN PerformanceResourceTiming](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceResourceTiming)). A `transferSize === 0` value confirms a Workbox or browser cache hit on warm reloads.

#### Recommended Custom User Timing Marks for Glyphide

Expose these marks in `apps/editor` and `packages/orchestrator` so both Playwright and `chrome-devtools-mcp` read identical phase names:

| Measure Name                        | Start -> End Location                                         | What It Isolates                                                  |
| ----------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------- |
| `glyphide:engine:load-factory`      | `engine.ts:166` before/after `deps.registry.loadFactory()`    | Dynamic chunk fetch and module evaluation                         |
| `glyphide:engine:init`              | `engine.ts:177` before/after `localOrchestrator.init(params)` | Worker spawn, WASM fetch/compile/instantiate, and RPC handshake   |
| `glyphide:engine:reset`             | `engine.ts:376` before/after `orchestrator.reset()`           | QuickJS context recreate vs MicroPython full WASM reload          |
| `glyphide:engine:run`               | `engine.ts:381` before/after `orchestrator.run()`             | Code evaluation plus RPC round-trip latency                       |
| `glyphide:engine:interrupt-recover` | `orchestrator.ts:292-330` across `interrupt()`                | Worker kill and cold respawn recovery time                        |
| `glyphide:output:flush`             | `output.ts:97-114` inside `flush()`                           | Main-thread batch commit cost per animation frame                 |
| `glyphide:url:save`                 | `url-persistence.ts:85-97` inside `save()`                    | `fflate.deflateSync` + base64 + `history.replaceState` typing tax |

### 3.2 Lighthouse, Lighthouse CI (`@lhci/cli`), and User Flows

Lighthouse audits page load performance, Progressive Web App (PWA) readiness, accessibility, and best practices ([GoogleChrome/lighthouse](https://github.com/GoogleChrome/lighthouse)).

- **Lighthouse CI (`@lhci/cli`)** automates `navigation` audits over URL lists via `lighthouserc.json` ([GoogleChrome/lighthouse-ci](https://github.com/GoogleChrome/lighthouse-ci)). It works well for initial-load checks, PWA manifest checks, and SEO/best-practice assertions.
- **Lighthouse User Flows** (`startFlow` in core `lighthouse`) supports three modes via Puppeteer or Playwright ([Lighthouse User Flows Docs](https://github.com/GoogleChrome/lighthouse/blob/main/docs/user-flows.md)). `startNavigation` measures cold and warm page loads. `startTimespan` and `endTimespan` measure INP, Total Blocking Time (TBT), and CLS during typing, code runs, or scrolling. `snapshot` audits DOM states such as open modals. `@lhci/cli` focuses on standard navigation URLs, so scripted User Flows run through a small Node.js script.

**Limitations for Glyphide:** Lighthouse performance scores fluctuate on shared CI runners, and Lighthouse has limited visibility into background Web Worker WASM execution. Use Lighthouse User Flows for scheduled or pre-release audits and PWA verification. Do not gate every pull request on a Lighthouse composite performance score.

---

## 4. Micro-Benchmarks and Statistical Rigor

### 4.1 Vitest Bench (`vitest bench`)

Vitest includes a built-in benchmark runner powered by `tinybench` ([Vitest Benchmarking Guide](https://vitest.dev/guide/features#benchmarking)). Because Glyphide already runs Vitest `5.1.2`, adding benchmarks requires zero new test runners.

Vitest supports machine-readable baselines and before/after diffs via CLI flags ([Vitest Benchmark CLI](https://vitest.dev/config/#benchmark-outputjson)):

```bash
# Save baseline on main or before an edit
pnpm --filter @glyphide/rpc-protocol exec vitest bench --outputJson bench-baseline.json

# Compare after an edit
pnpm --filter @glyphide/rpc-protocol exec vitest bench --compare bench-baseline.json
```

**High-value micro-benchmark targets in Glyphide:**

1. `@glyphide/rpc-protocol/guards`: runtime guard throughput on valid and malformed `ENGINE.OUTPUT` notifications (hot path up to 5,000 messages per second).
2. `@glyphide/orchestrator`: `MessageBus` + `DirectTransport` round-trip and high-frequency notification dispatch.
3. `@glyphide/url-migration/codec`: `encodePayload` and `decodePayload` across 1 KB, 10 KB, and 64 KB source buffers.
4. `OutputRateLimiter` (`packages/quickjs-engine/src/output-rate-limiter.ts`): per-message `shouldAllowMessage()` cost under flood conditions.
5. `apps/editor/src/helpers/console-projection.ts`: incremental append and group toggle latency across 5,000 entries.

### 4.2 Browser Benchmark Repeatability and CI Variance

Shared GitHub Actions runners (`ubuntu-latest`) experience noisy-neighbor Central Processing Unit (CPU) jitter. Single-run wall-clock milliseconds produce false regressions and erode trust in CI.

**Note on `google/tachometer`:** The `google/tachometer` repository is **archived and read-only** ([google/tachometer](https://github.com/google/tachometer)). Do not add `tachometer` as a dependency. Instead, apply its statistical principles inside a lightweight Playwright benchmark runner:

1. **Interleave A/B runs locally.** When an agent evaluates a change locally, alternate baseline and candidate builds (`A, B, A, B, ...`) after 1 to 2 warmup iterations. Interleaving cancels thermal throttling and background OS drift.
2. **Report median, p95, and Interquartile Range (IQR).** Never compare arithmetic means. Report `n` (at least 7 runs for local A/B, or 5 runs for scheduled CI), median, IQR, and p95. Treat a change as real only when medians separate beyond the IQR or a two-sample Mann-Whitney U test reaches significance.
3. **Apply deterministic CPU throttling via CDP.** Calling `Emulation.setCPUThrottlingRate({ rate: 4 })` simulates mid-tier hardware and magnifies main-thread JavaScript bottlenecks (such as synchronous `deflateSync` on keystrokes) above timer noise ([CDP Emulation Domain](https://chromedevtools.github.io/devtools-protocol/tot/Emulation/#method-setCPUThrottlingRate)).
4. **Gate PR CI on deterministic metrics, not wall-clock time.** In `.github/workflows/precheck.yml`, enforce zero-variance budgets: bundle bytes, LoAF count under fixed synthetic load, DOM node count, JS heap growth across soak iterations, and zero console/network errors. Reserve wall-clock timing comparisons for local agent A/B loops and trend-only scheduled runs.

---

## 5. Bundle, Chunk, and WebAssembly Analysis (Vite 8 / Rolldown)

Glyphide builds `apps/editor` with **Vite `8.4.2`** (`apps/editor/package.json:47`), which uses **Rolldown** as its unified Rust bundler and exposes `build.rolldownOptions` ([Vite 8 Build Options](https://vite.dev/config/build-options)). Older tools that assume Rollup internals or esbuild metafiles require verification against Rolldown.

### 5.1 Bundle Inspection Tools Compatible with Vite 8

| Tool                                                    | Vite 8 / Rolldown Status                                                                                                         | Best Use Case                                                                                                                                                                  |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **DevTools for Rolldown (`@vitejs/devtools-rolldown`)** | Native first-party Vite 8 support ([Vite DevTools](https://vite.dev/guide/devtools))                                             | Deep local diagnostics: module graphs, plugin hook times (`lucideSolidCompatPlugin`, `@tailwindcss/vite`, `@solidjs/vite-plugin`), duplicate packages, and build session diffs |
| **Rolldown `devtools: { mode: "report" }`**             | Native Rolldown option ([Rolldown Options](https://rolldown.rs/reference/))                                                      | Machine-readable JSON build report (chunks, modules, import graph, rendered sizes) that an AI agent can diff directly                                                          |
| **`rollup-plugin-visualizer`**                          | Compatible via Rolldown Rollup-plugin layer ([rollup-plugin-visualizer](https://www.npmjs.com/package/rollup-plugin-visualizer)) | Quick standalone HTML treemap with gzip and Brotli sizes                                                                                                                       |
| **Sonda (`sonda/rolldown`)**                            | Native Rolldown plugin ([Sonda Docs](https://sonda.dev/))                                                                        | Accurate post-minification source-map size attribution                                                                                                                         |

### 5.2 Automated Bundle Budgets (`size-limit` + `@size-limit/file`)

Use **`size-limit`** paired with **`@size-limit/file`** ([ai/size-limit](https://github.com/ai/size-limit)). Unlike `@size-limit/webpack` or `@size-limit/esbuild`, `@size-limit/file` does not re-bundle the app. It measures the exact Vite 8 production outputs in `apps/editor/dist/` with Brotli compression by default.

Configure separate budgets in `apps/editor/.size-limit.json` for the initial shell, engine workers, and lazy WASM assets:

```json
[
  {
    "name": "Editor Initial JS Shell",
    "path": "dist/assets/index-*.js",
    "limit": "125 kB"
  },
  {
    "name": "Editor Initial CSS",
    "path": "dist/assets/index-*.css",
    "limit": "10 kB"
  },
  {
    "name": "QuickJS WASM Assets",
    "path": "dist/assets/emscripten-module-*.wasm",
    "limit": "1303 kB"
  },
  {
    "name": "MicroPython WASM Asset",
    "path": "dist/assets/micropython-*.wasm",
    "limit": "183 kB"
  },
  {
    "name": "Engine Workers JS",
    "path": [
      "dist/assets/quickjs-worker-*.js",
      "dist/assets/micropython-worker-*.js"
    ],
    "limit": "32 kB"
  }
]
```

Note that Vite 8 currently emits four `emscripten-module-*.wasm` variants for QuickJS totaling 1.21 MB Brotli (about 4.2 MB uncompressed). Running `pnpm eval:size` checks these ceilings against `apps/editor/dist/`, and `size-limit --json` outputs a clean JSON array for both CI checks and AI agent diffs.

### 5.3 WebAssembly Binary Inspection

`rustwasm/twiggy` is **archived and read-only** after the sunset of the Rust and WebAssembly Working Group ([rustwasm/twiggy](https://github.com/rustwasm/twiggy)). Skip `twiggy`.

Glyphide consumes prebuilt `.wasm` binaries from `quickjs-emscripten` and `@micropython/micropython-webassembly-pyscript` (`packages/quickjs-engine/package.json:34`, `packages/micropython-engine/package.json:34`). Routine CI only needs raw and Brotli byte budgets via `@size-limit/file` plus `PerformanceResourceTiming` checks confirming that `.wasm` assets load lazily rather than blocking initial paint. If an upstream engine upgrade spikes binary size, inspect WASM sections on demand with Bytecode Alliance's actively maintained [`wasm-tools`](https://github.com/bytecodealliance/wasm-tools) (`wasm-tools objdump`).

---

## 6. Memory Leak and Hidden Bug Discovery

### 6.1 Memory Leak Detection

Glyphide owns several leak-prone lifecycles: CodeMirror `EditorView` mount/unmount (`CodeField.tsx:125-131`), SolidJS reactive roots (`engine.ts:135,435-438`), `ResizeObserver` subscriptions (`VirtualList.tsx:207-253`), Web Worker creation/termination (`orchestrator.ts:292-373`), and QuickJS `QuickJSHandle` manual `.dispose()` calls (`quickjs-adapter.ts:82-88,203,219`).

#### Approach 1: Playwright + CDP Soak Tests (Recommended for CI and Agent Checks)

In a Playwright test, open a CDP session and run a deterministic soak scenario (for example: 15 engine switches between QuickJS and MicroPython, 30 runs of code emitting 2,000 console lines followed by Clear, and 10 modal open/close cycles). Before measuring, force garbage collection:

1. Call `await cdp.send("HeapProfiler.enable")` and `await cdp.send("HeapProfiler.collectGarbage")`.
2. Call `await cdp.send("Performance.getMetrics")` and read `JSHeapUsedSize`, `Nodes`, and `JSEventListeners` ([CDP Performance Domain](https://chromedevtools.github.io/devtools-protocol/tot/Performance/#method-getMetrics)).
3. Repeat the cycle `N` times and assert that post-GC `Nodes`, `JSEventListeners`, and `JSHeapUsedSize` stay flat within a tight tolerance band after warmup.

#### Approach 2: Heap Snapshot Forensics (`chrome-devtools-mcp` and Meta `memlab`)

When a soak test detects a growing heap or node count, capture and diff heap snapshots to locate retaining paths:

- **`chrome-devtools-mcp --memoryDebugging=true`** gives the AI agent `take_heapsnapshot`, `compare_heapsnapshots`, `get_heapsnapshot_summary`, and `get_heapsnapshot_retaining_paths` directly inside the live browser session ([ChromeDevTools/chrome-devtools-mcp](https://github.com/ChromeDevTools/chrome-devtools-mcp)).
- **Meta `memlab`** (`meta/memlab`, formerly `facebook/memlab`) remains **actively maintained** (not archived) and now ships its own MCP server exposing `memlab_load_snapshot`, `memlab_leak_report`, and `memlab_settle_check` ([meta/memlab](https://github.com/facebook/memlab)). Use `memlab` for offline analysis of large `.heapsnapshot` files captured by CI soak jobs, or when automated detached-DOM leak clustering is needed.

#### Cross-Origin Isolation (`measureUserAgentSpecificMemory`) and GitHub Pages

The web API `performance.measureUserAgentSpecificMemory()` estimates total JS plus WebAssembly linear memory across windows and dedicated workers ([MDN measureUserAgentSpecificMemory](https://developer.mozilla.org/en-US/docs/Web/API/Performance/measureUserAgentSpecificMemory)). However, browsers require Cross-Origin Isolation:

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

GitHub Pages does not allow custom HTTP response headers (`.github/workflows/release-and-deploy.yml:81-83`). Developers sometimes inject these headers client-side via `coi-serviceworker`. **Do not adopt `coi-serviceworker` in Glyphide:**

1. **Direct Service Worker conflict.** A browser origin allows only one controlling Service Worker per scope. `coi-serviceworker` fights Glyphide's Workbox Service Worker generated by `vite-plugin-pwa` (`apps/editor/vite.config.ts:75-126`), breaking offline caching or isolation.
2. **First-visit reload penalty.** `coi-serviceworker` forces a full page reload on first visit, which degrades startup latency and conflicts with Glyphide's `registerType: "prompt"` update flow (`pwa-registration.tsx:32-44`).
3. **Unnecessary in production.** Neither QuickJS nor MicroPython in Glyphide uses `SharedArrayBuffer`. If you want `measureUserAgentSpecificMemory()` to verify WASM linear memory in synthetic tests, emit COOP/COEP headers only on the local Playwright preview server (`vite.config.ts` `preview.headers` in test mode) without touching GitHub Pages production behavior.

### 6.2 Uncovering Hidden Bugs

Pair performance metrics with three automated bug-discovery gates:

1. **Strict Playwright Runtime Error Gate.** Attach global listeners in a shared Playwright fixture so every E2E test fails immediately on any `pageerror`, any `console.error`, any HTTP response `>= 400`, any `requestfailed`, or any Service Worker registration error. Also test offline reload after SW activation to verify that cached `.wasm` and worker chunks execute without network access.
2. **Automated Accessibility Auditing (`@axe-core/playwright`).** Maintained by Deque Systems, `@axe-core/playwright` runs WCAG 2.2 AA rules against the real rendered DOM ([axe-core-npm](https://github.com/dequelabs/axe-core-npm)). Run scans across the default workspace, dark and light themes, `SettingsModal`, `EngineSelectorCommand`, `ShareModal`, `TrustRequiredModal`, and populated `ConsolePane` output.
3. **Property-Based Fuzz Testing (`fast-check`).** Maintained at [`dubzzz/fast-check`](https://github.com/dubzzz/fast-check), `fast-check` runs inside existing Vitest suites with zero browser overhead. Target two critical boundaries:
   - `@glyphide/url-migration`: round-trip fuzzing of `encodePayload`/`decodePayload` and `migrateUrl` with Unicode, control characters, truncated base64, and 100 KB buffers (this directly exposes the `codec.ts:28` spread stack overflow).
   - `@glyphide/rpc-protocol/guards`: fuzzing `isJsonRpcMessage` and related guards with arbitrary nested objects, prototype keys (`__proto__`, `constructor`, `toString`), `NaN`, and `Infinity`.

---

## 7. Agent-in-the-Loop Evaluation Architecture

An AI coding agent makes reliable optimizations only when measurements are repeatable, structured, and diffable.

### 7.1 The Before/After Evaluation Loop

```mermaid
flowchart LR
    A["1. Capture Baseline (eval-baseline.json)"] --> B["2. Inspect Bottlenecks (LoAF, Marks, Heap, Bundle)"]
    B --> C["3. Form Hypothesis and Edit Code"]
    C --> D["4. Validate Correctness (typecheck, lint, test)"]
    D --> E["5. Re-Measure Candidate (eval-candidate.json)"]
    E --> F["6. Diff Against Thresholds"]
    F -->|Pass and Improve| G["Accept Edit"]
    F -->|Regress or Flat| H["Revert or Iterate"]
```

### 7.2 Machine-Readable Telemetry Contract

Store local and CI evaluation runs in a single versioned JSON schema (`eval-report.json`) written by a repo script (for example, `pnpm eval:perf -- --out eval-baseline.json`). Every field uses explicit units and statistical bounds:

```json
{
  "schemaVersion": "1.0.0",
  "meta": {
    "gitSha": "abc1234",
    "timestamp": "2026-12-15T23:00:00Z",
    "browser": "chromium-134",
    "cpuThrottlingRate": 4,
    "runs": 7
  },
  "gates": {
    "pageErrors": 0,
    "consoleErrors": 0,
    "failedRequests": 0,
    "axeViolations": 0,
    "swOfflineRunPassed": true
  },
  "bundleBytes": {
    "initialShellJsBrotli": 112400,
    "initialCssBrotli": 14800,
    "quickjsWasmBrotli": 286000,
    "micropythonWasmBrotli": 342000
  },
  "microBench": {
    "rpcGuardOutputOpsPerSec": { "median": 4200000, "iqr": 85000 },
    "urlEncode10kbMs": { "median": 1.42, "iqr": 0.08 }
  },
  "browserMetrics": {
    "lcpMs": { "median": 610, "p95": 680, "iqr": 35 },
    "inpTyping50kbMs": { "median": 28, "p95": 42, "iqr": 6 },
    "cls": { "median": 0.0, "p95": 0.0, "iqr": 0.0 },
    "loafCountDuringFlood": { "median": 0, "p95": 1, "iqr": 0 },
    "quickjsColdInitMs": { "median": 185, "p95": 210, "iqr": 14 },
    "micropythonResetMs": { "median": 92, "p95": 108, "iqr": 9 }
  },
  "memorySoak": {
    "cycles": 15,
    "jsHeapDeltaBytes": 420000,
    "domNodesDelta": 0,
    "eventListenersDelta": 0
  }
}
```

A companion diff script (`pnpm eval:diff eval-baseline.json eval-candidate.json`) returns exit code `0` when all hard gates pass and no metric regresses beyond its configured tolerance, or exit code `1` with a structured JSON failure summary.

### 7.3 Execution Cadence Across the Lifecycle

| Tier                                | Where It Runs                                           | Typical Duration        | Tools and Checks                                                                                                                                                                       |
| ----------------------------------- | ------------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Fast inner loop**              | Developer or AI agent local machine                     | 15 seconds to 2 minutes | `vitest bench --compare`, `@size-limit/file`, targeted Playwright perf/error spec, `chrome-devtools-mcp` live trace and heap diff                                                      |
| **2. PR CI gates**                  | `.github/workflows/precheck.yml`                        | 2 to 4 minutes          | Existing `lint`, `typecheck`, `test` (including `fast-check`), plus `@size-limit/file`, Playwright E2E with strict error gate, SW offline test, and `@axe-core/playwright`             |
| **3. Deep scheduled / pre-release** | Weekly GitHub Actions `schedule` or `workflow_dispatch` | 5 to 10 minutes         | 5-run throttled Playwright performance trace, 30-cycle CDP memory soak test, Lighthouse User Flows (`navigation` + `timespan` + `snapshot`), and live GitHub Pages URL synthetic check |

### 7.4 Production Visibility Under GitHub Pages Constraints

Glyphide deploys as a static site on GitHub Pages with zero backend (`.github/workflows/release-and-deploy.yml:51-83`). This creates two constraints for Real User Monitoring (RUM):

1. **Chrome User Experience Report (CrUX) eligibility.** CrUX aggregates real Chrome user Core Web Vitals automatically and strips query parameters and URL fragments, which helps Glyphide's URL-encoded share links aggregate under one origin ([CrUX Methodology](https://developer.chrome.com/docs/crux/methodology)). However, Google enforces an undisclosed minimum visitor threshold, so low-traffic GitHub Pages origins often have no CrUX data.
2. **No first-party ingestion endpoint.** Sending `web-vitals` beacons requires a backend or third-party collector. Until Glyphide adds a privacy-preserving endpoint (such as Cloudflare Web Analytics or an edge beacon), monitor production with scheduled synthetic checks. Run a GitHub Actions Playwright and Lighthouse User Flow check against the live GitHub Pages URL after each release.

---

## 8. Verdict: Adopt vs Skip Matrix and Roadmap

### 8.1 Tool Recommendation Matrix

| Tool                                                    | Decision               | Maintenance Status           | Vite 8 / Vitest 5 Fit                           | Rationale                                                                                                          |
| ------------------------------------------------------- | ---------------------- | ---------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **Playwright (`@playwright/test`)**                     | **Adopt (Phase 1)**    | Active (Microsoft)           | Native (tests built `dist/` via `vite preview`) | Covers real Workers, WASM, CodeMirror, SW, CDP metrics, error traps, and JSON reports                              |
| **`chrome-devtools-mcp`**                               | **Adopt (Phase 1)**    | Active (Google)              | Browser-level                                   | Best interactive MCP server for AI agents collecting traces, LoAF, CWV, and heap diffs (`--memoryDebugging=true`)  |
| **Vitest Bench (`vitest bench`)**                       | **Adopt (Phase 1)**    | Active (Vitest 5)            | Built-in (`vitest` 5.1.2)                       | Zero new dependencies. Native `--outputJson` and `--compare` for pure hot-path micro-benchmarks                    |
| **User Timing + LoAF + `web-vitals`**                   | **Adopt (Phase 1)**    | W3C / Active (Google)        | Framework-agnostic                              | Lightweight structured telemetry for custom engine phases and INP/LoAF attribution                                 |
| **`size-limit` + `@size-limit/file`**                   | **Adopt (Phase 1)**    | Active (`ai/size-limit`)     | Agnostic (measures `dist/` files directly)      | Deterministic PR bundle and `.wasm` budgets with Brotli sizes and JSON output                                      |
| **DevTools for Rolldown (`@vitejs/devtools-rolldown`)** | **Adopt (Phase 1)**    | Active (Vite 8)              | Native Vite 8 / Rolldown                        | First-party module graph, plugin cost, and chunk inspection without Rollup workarounds                             |
| **`@axe-core/playwright`**                              | **Adopt (Phase 2)**    | Active (Deque)               | Integrates in Playwright                        | Automated WCAG 2.2 AA checks across all modals, themes, and console states                                         |
| **`fast-check`**                                        | **Adopt (Phase 2)**    | Active (`dubzzz/fast-check`) | Native in Vitest 5                              | Uncovers edge-case crashes like `codec.ts:28` stack overflow and malformed RPC envelopes                           |
| **Lighthouse User Flows (`lighthouse`)**                | **Adopt (Phase 3)**    | Active (Google)              | Browser-level                                   | Scheduled PWA, cold/warm load, and timespan audits against `vite preview` and live GitHub Pages                    |
| **Vitest Browser Mode (`@vitest/browser-playwright`)**  | **Optional (Phase 3)** | Active (Vitest 5)            | Native Vitest 5                                 | Useful later for isolated `VirtualList` and `CodeField` layout tests. Full Playwright E2E has higher immediate ROI |
| **Meta `memlab`**                                       | **Optional (Phase 3)** | Active (`meta/memlab`)       | Standalone / MCP                                | Keep for deep offline `.heapsnapshot` forensics if CDP soak tests find complex leaks                               |
| **`@playwright/mcp`**                                   | **Optional (Ad hoc)**  | Active (Microsoft)           | Browser-level                                   | Secondary to `chrome-devtools-mcp`. Use only when interactive Firefox or WebKit debugging is required              |
| **`@lhci/cli`**                                         | **Skip**               | Active (Google)              | URL-list oriented                               | Focuses on `navigation` URL lists. Scripted Lighthouse User Flows fit an interactive IDE better                    |
| **`google/tachometer`**                                 | **Skip**               | **Archived (read-only)**     | N/A                                             | Unmaintained. Adopt its interleaved median/IQR methodology directly in Playwright                                  |
| **`rustwasm/twiggy`**                                   | **Skip**               | **Archived (read-only)**     | N/A                                             | Unmaintained. Glyphide ships prebuilt `.wasm` packages tracked by `@size-limit/file`. Use `wasm-tools` on demand   |
| **`coi-serviceworker`**                                 | **Skip**               | Maintenance workaround       | Conflicts with `vite-plugin-pwa`                | Breaks Workbox SW scope and adds a first-visit reload loop. Glyphide does not require `SharedArrayBuffer`          |

### 8.2 Phased Adoption Roadmap

#### Phase 1: High-ROI Baseline and Agent Inner Loop

- [x] Add User Timing marks (`glyphide:*`) in `apps/editor/src/core/models/engine.ts`, `output.ts`, `url-persistence.ts`, and `packages/orchestrator/src/orchestrator.ts`.
- [x] Add `@playwright/test` with a strict runtime error fixture (`pageerror`, `console.error`, failed requests, HTTP `>= 400`) and core E2E flows: QuickJS run, MicroPython run, infinite-loop interrupt and recovery, 50 KB buffer typing, and 2,000-line console flood.
- [x] Add `size-limit` and `@size-limit/file` budgets in `apps/editor/.size-limit.json` for initial JS, initial CSS, engine workers, and both `.wasm` binaries (`pnpm eval:size`).
- [x] Add `pnpm eval:perf` and `pnpm eval:diff` scripts emitting and comparing `apps/editor/e2e/baseline.json` (5 CPU-throttled runs plus a 10-cycle CDP memory soak).
- [ ] Add `vitest bench` suites for `@glyphide/rpc-protocol/guards`, `@glyphide/url-migration/codec`, `OutputBatchWriter` (replaced `OutputRateLimiter` in #339), and `console-projection.ts`.
- [ ] Inspect chunk internals with `@vitejs/devtools-rolldown` and configure `chrome-devtools-mcp --memoryDebugging=true` in the AI agent environment.
- [ ] Add an automated Workbox Service Worker offline execution check inside Playwright.

#### Phase 2: Deterministic PR CI Gates

- [x] Add `fast-check` property-based tests inside `@glyphide/url-migration` and `@glyphide/rpc-protocol` running automatically under `pnpm test`.
- [ ] Add bundle budget (`pnpm eval:size`) and Playwright E2E (`pnpm test:e2e`) jobs to `.github/workflows/precheck.yml`.
- [ ] Add `@axe-core/playwright` assertions covering the default workspace, dark and light themes, and every modal dialog.

#### Phase 3: Deep Soak, Profiling, and Production Lifecycle

- [ ] Add a scheduled GitHub Actions workflow running a 30-cycle CDP memory soak test and a 5-run CPU-throttled Playwright LoAF/CWV benchmark.
- [ ] Add a Lighthouse User Flow script (`navigation` + `timespan` + `snapshot`) targeting both `vite preview` and the live GitHub Pages deployment after releases.
- [ ] Introduce `@vitest/browser-playwright` selectively for layout-dependent component suites (`VirtualList`, `CodeField`) if component regressions appear.

### 8.3 Pilot Baseline Status

The initial pilot run captured `apps/editor/e2e/baseline.json` (`chromium-160.0.8195.19`, `cpuThrottlingRate: 4`, 5 runs) and immediately surfaced four concrete defects for follow-up tickets:

1. **Share-URL stack overflow (`packages/url-migration/src/codec.ts:28`):** `fast-check` triggered `RangeError: Maximum call stack size exceeded` on 200,000-character incompressible inputs (tracked with `it.fails` until fixed).
2. **Tooltip pointer interception (`apps/editor/src/components/atoms/Popover.tsx`):** after interrupting execution, the `Run Code Ctrl+Enter` tooltip stays open with `pointer-events-auto` and blocks clicks on the `Clear` button below.
3. **Typing jank on 50 KB buffers:** 20 keystrokes triggered 7 LoAF entries with a 72.0 ms max event duration (`urlSaveMedianMs: 6.4 ms` per keystroke).
4. **QuickJS WASM bloat and cold load latency:** Vite 8 emits four `emscripten-module-*.wasm` files (1.21 MB Brotli), and `quickjsLoadFactoryMs` measures 492.0 ms under 4x CPU throttling.

---

## 9. Primary Sources

- Playwright Documentation (CDPSession, Workers, Page Events, JSON Reporter): https://playwright.dev/docs/intro , https://playwright.dev/docs/api/class-cdpsession , https://playwright.dev/docs/test-reporters
- Chrome DevTools Protocol Specification (`Performance`, `HeapProfiler`, `Emulation`): https://chromedevtools.github.io/devtools-protocol/
- Chrome DevTools MCP Server (`ChromeDevTools/chrome-devtools-mcp`): https://github.com/ChromeDevTools/chrome-devtools-mcp
- Playwright MCP Server (`microsoft/playwright-mcp`): https://github.com/microsoft/playwright-mcp
- Vitest Documentation (Browser Mode, Playwright Provider, Benchmarking): https://vitest.dev/guide/browser/ , https://vitest.dev/config/browser/playwright , https://vitest.dev/guide/features#benchmarking
- Vite 8 and Rolldown Documentation: https://vite.dev/config/build-options , https://vite.dev/guide/devtools , https://rolldown.rs/reference/
- W3C and MDN Web Performance APIs (User Timing, LoAF, Resource Timing, `measureUserAgentSpecificMemory`): https://developer.mozilla.org/en-US/docs/Web/API/Performance_API/User_timing , https://developer.mozilla.org/en-US/docs/Web/API/PerformanceLongAnimationFrameTiming , https://w3c.github.io/long-animation-frames/ , https://developer.mozilla.org/en-US/docs/Web/API/Performance/measureUserAgentSpecificMemory
- Google `web-vitals` Library: https://github.com/GoogleChrome/web-vitals
- Lighthouse and User Flows: https://github.com/GoogleChrome/lighthouse , https://github.com/GoogleChrome/lighthouse/blob/main/docs/user-flows.md , https://github.com/GoogleChrome/lighthouse-ci
- Chrome UX Report (CrUX) Methodology: https://developer.chrome.com/docs/crux/methodology
- Size Limit (`ai/size-limit`): https://github.com/ai/size-limit
- Bytecode Alliance `wasm-tools`: https://github.com/bytecodealliance/wasm-tools
- Meta MemLab (`facebook/memlab` / `meta/memlab`): https://github.com/facebook/memlab
- Deque `@axe-core/playwright`: https://github.com/dequelabs/axe-core-npm
- `fast-check`: https://github.com/dubzzz/fast-check
- Archived Repositories Verified Read-Only: https://github.com/google/tachometer , https://github.com/rustwasm/twiggy
