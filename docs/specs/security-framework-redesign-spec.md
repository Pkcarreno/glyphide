# Specification: Security Framework Redesign, Shared Network Policy, and Three-Tier Verification

- **Scope**: `@glyphide/network-policy`, `@glyphide/quickjs-engine`, `@glyphide/micropython-engine`, `@glyphide/url-migration`, `@glyphide/integration-tests`, and `@glyphide/editor`
- **Reference**: `GLOSSARY.md`, ADR 0002 (QuickJS Fetch Network Policy), ADR 0004 (Engine Security Boundaries, Shared Network Policy, and Three-Tier Verification), and the static Threat Model document

---

## Problem Statement

Users expect Glyphide to run untrusted JavaScript and Python code safely inside the browser. Code must not leak local services, credentials, or origin storage, and must not freeze the app. Contributors also expect security tests to catch real regressions during commits, pushes, and pull requests.

Today, both expectations break down in four ways:

1. **False-green tests hide live vulnerabilities.** Running the security suite reports 30 executed tests and zero vulnerabilities, yet nine scenarios pass without proving defense. Seven MicroPython probes pass only because tests run in Node.js, where browser globals such as `XMLHttpRequest`, `indexedDB`, and `Worker` do not exist. Two error-recovery probes pass unconditionally because their secure and vulnerable markers match. Two MicroPython denial-of-service probes stay skipped while the summary hides skipped counts.
2. **Brittle custom reporting disrupts developer workflows and fails open.** A custom Vitest reporter overwrites a hardcoded tracked Markdown file on every run, duplicates scenario metadata, and exits with status code zero on uncaught exceptions, unhandled rejections, or runtime aborts. Build caching tracks that file as an output while omitting shared test helpers from inputs.
3. **Production gaps expose MicroPython and URL ingress.** In a real browser Web Worker, MicroPython's `import js` exposes the host Worker global scope, leaving PWA caches, `BroadcastChannel`, `postMessage`, `Function`, and `eval` reachable to untrusted Python code. MicroPython's HTTP Host Bridge forwards synchronous `XMLHttpRequest` calls without URL, redirect, header, or response-size controls. MicroPython initialization skips validation for timeout and memory limits. Shared URL decoding inflates compressed payloads without a maximum byte cap.
4. **Misplaced QuickJS restrictions hurt playground usability without adding host isolation.** QuickJS freezes `Object.prototype` and hides `Function` and `eval` inside WebAssembly linear memory, which breaks valid JavaScript snippets without strengthening the host boundary. At the same time, no real-browser test verifies Dedicated Web Worker isolation, synchronous MicroPython termination, the URL Trust Gate, or production Content Security Policy compliance.

---

## Solution

Replace the ad-hoc audit suite with a fail-closed, three-tier security architecture and close every confirmed sandbox and privacy gap across engines, URL decoding, and the editor:

1. **Unified test execution with native stdout reporting.** Fold Node security tests into the main test command through Vitest projects with native stdout reporters (`default` locally and `github-actions` in CI), deleting the custom reporter, the standalone security config, and the tracked dated audit file. Keep a dedicated filter command for running only the security project on demand.
2. **Shared network policy and hardened MicroPython sandbox.** Extract a zero-dependency `@glyphide/network-policy` package shared by QuickJS and MicroPython. Isolate MicroPython `import js` at the bridge root so host Worker globals stay unreachable. Enforce full network-policy parity inside MicroPython's private HTTP Host Bridge, validate all MicroPython Engine Parameters on initialization, and enforce a streaming 512 KB decompression limit on shared URL decoding.
3. **Real-browser Worker security gate in CI.** Add a Chromium Playwright security suite against the production build. Verify real Dedicated Web Worker isolation, real `XMLHttpRequest` and `fetch` blocking, real `Interrupt` recovery for synchronous MicroPython loops and memory bombs, URL Trust Gate enforcement, and zero Content Security Policy violations. Run this suite as a dedicated pull-request job in CI and keep Playwright out of local Git hooks.
4. **Primordial-safe QuickJS Host Bridges and build-only CSP.** Capture all built-in primordials inside QuickJS guest preludes so standard JavaScript (`eval`, `Function`, prototype mutation) works safely inside WebAssembly without corrupting `console`, timers, or `fetch` Host Bridges. Inject a build-only production `<meta>` Content Security Policy that preserves all existing editor, CodeMirror, PWA, WebAssembly, and public `fetch` behavior.

---

## User Stories

1. As a developer running the main test command, I want unit, integration, and security tests to execute together in one unified run, so that security regressions fail alongside functional regressions.
2. As a developer running local Git hooks, I want security tests to execute automatically through the unified test suite with sound Turborepo caching, so that commits and pushes stay fast when engine code does not change.
3. As a developer debugging a security issue, I want a dedicated security filter command that runs only the security project and prints directly to stdout, so that I can iterate quickly without generating files.
4. As a repository maintainer, I want zero tracked Markdown files mutated during test runs, so that failing or passing tests never dirty Git status.
5. As a pull-request reviewer, I want native GitHub Actions test annotations on security failures, so that failing invariants appear inline on the pull request.
6. As a security maintainer, I want any uncaught exception, unhandled rejection, or WebAssembly abort during security tests to exit non-zero, so that runner crashes never pass CI silently.
7. As a security maintainer, I want zero skipped tests inside the Node security suite, so that disabled scenarios never hide behind a green summary.
8. As a security maintainer, I want one static threat model document mapping every security invariant to its enforcing package and verification tier, so that security guarantees stay auditable over time.
9. As an engine maintainer, I want one shared zero-dependency `@glyphide/network-policy` package used by both QuickJS and MicroPython, so that URL, IP, redirect, header, and byte-limit rules never drift between languages.
10. As a user running shared Python code, I want `import js` isolated to an empty frozen object, so that untrusted Python cannot reach host Worker APIs (`caches`, `indexedDB`, `BroadcastChannel`, `navigator.storage`, `Worker`, `postMessage`, `Function`, or `eval`).
11. As a user running shared Python code, I want internal HTTP bridge bindings deleted after initialization, so that Python code cannot bypass the HTTP Host Bridge.
12. As a security engineer, I want MicroPython's network policy enforced in JavaScript, so that Python introspection cannot bypass URL, header, or size checks.
13. As a user running Python HTTP code (`urequests`, `requests`, `urllib.request`), I want public `http:` and `https:` requests to work normally, so that legitimate API examples continue to run.
14. As a user running untrusted Python code, I want private IPs, loopback, cloud metadata, non-HTTP schemes, and embedded URL credentials blocked by default, so that scripts cannot probe my local network or filesystem.
15. As a user running untrusted Python code, I want final redirected URLs checked by the same policy, so that a public server cannot redirect Python onto localhost or metadata services.
16. As a user running untrusted Python code, I want `Cookie`, `Authorization`, and `Proxy-Authorization` stripped, credentials omitted, and `Set-Cookie` dropped, so that scripts cannot leak sensitive credentials.
17. As a user running untrusted Python code, I want responses above the byte limit (4 MB default) rejected early, so that oversized responses cannot exhaust Python WebAssembly memory.
18. As an integration test author, I want a constructor-only private-network opt-in on MicroPython that ignores JSON-RPC params, so that local tests work without weakening defaults.
19. As a host orchestrator caller, I want MicroPython initialization to validate timeout, memory limit, Output Memory Limit, and max fetch response bytes first, so that hostile Engine Parameters fail cleanly.
20. As a host orchestrator caller, I want MicroPython initialization to echo confirmed numeric limits, so that QuickJS and MicroPython expose consistent initialization contracts.
21. As a user opening a crafted shared URL, I want payload decompression aborted once inflated output exceeds 512 KB, so that a small deflate bomb cannot exhaust main-thread memory before the Trust Gate renders.
22. As a user opening a valid shared URL, I want normal compressed snippets up to 512 KB decoded without regression, so that existing share links continue to load.
23. As a user opening a shared URL containing untrusted code, I want zero engine initialization or code execution until I explicitly grant trust, so that opening a link never runs attacker code automatically.
24. As a user running a MicroPython infinite loop or dictionary memory bomb in the browser, I want `Interrupt` to destroy the blocked Dedicated Web Worker and recover a working Python engine, so that runaway Python scripts never freeze the editor permanently.
25. As a security maintainer, I want a real Chromium Playwright security suite verifying real Dedicated Web Worker globals, real browser `XMLHttpRequest` and `fetch` blocking, real MicroPython Worker termination, and Trust Gate enforcement, so that browser-only behaviors receive automated verification.
26. As a pull-request reviewer, I want the Playwright security suite to run automatically in a dedicated CI job on every pull request, so that browser-level regressions block merges without requiring Chromium in local Git hooks.
27. As a JavaScript playground user, I want standard language features including `eval`, `Function`, and prototype mutation to work inside QuickJS WebAssembly, so that valid JavaScript code runs as expected.
28. As a security maintainer, I want all QuickJS guest preludes to capture built-in primordials before user code runs, so that guest prototype pollution cannot corrupt console tokenization, timers, `fetch`, `URL`, or `structuredClone` Host Bridges or touch host prototypes.
29. As a user loading the production web app, I want a build-only Content Security Policy blocking main-thread inline script execution and external Worker origins, so that future DOM bugs have defense-in-depth without affecting development hot reload.
30. As an editor user, I want the production Content Security Policy to preserve CodeMirror styling, WebAssembly execution, PWA offline caching, fonts, and public `fetch` calls with zero browser violations, so that app functionality and behavior stay unchanged.
31. As an orchestrator maintainer, I want the rapid-creation security test to assert exact zero active Transports after `Terminate`, so that Transport leaks fail deterministically rather than relying on loose timing thresholds.
32. As a security maintainer, I want error-recovery probes to assert both that the hostile probe failed with an isolation or policy error and that a follow-up execution succeeded, so that error-recovery tests cannot pass when the attack succeeds.

---

## Implementation Decisions

### 1. Unified Test Runner, Stdout Reporting, and Build Wiring

- Remove the standalone security Vitest config, the custom Markdown security reporter (including its process-abort exit-zero handler), and the tracked dated audit file.
- Unify `@glyphide/integration-tests` under one Vitest configuration using Vitest 5 projects:
  - An `integration` project running under `happy-dom` for functional integration and protocol conformance tests.
  - A `security` project running under `node` with forked process isolation (`maxWorkers: 1`, sequential execution, 20-second timeout, `passWithNoTests: false`).
- Configure native Vitest reporters at the root of the integration-tests config: `default` locally and `default` plus `github-actions` when running in CI.
- Remove the separate security task and tracked Markdown output from Turborepo configuration so the root test task executes the full unified suite using accurate package inputs.
- Keep the root `test:security` script as a filter alias invoking only the Vitest `security` project.
- Keep existing `lefthook` hooks (`pre-commit` and `pre-push`) running the unified test command so security checks inherit Turborepo caching automatically without a separate hook entry.
- Add `@glyphide/network-policy` build dependency to root lint tasks in Turborepo configuration, matching the other workspace library packages.
- Maintain a static threat model document under the security documentation directory as the authoritative map of trust boundaries, invariants, platform constraints, and verification tiers. Remove broken references to the deleted dated audit file and non-existent checklist file.

### 2. Shared Network Policy Package (`@glyphide/network-policy`)

- Create a new internal zero-dependency ESM workspace package `@glyphide/network-policy` built with unbundled declaration output and direct module exports (no barrel file), following existing library package conventions.
- Move the network policy implementation and constants out of `@glyphide/quickjs-engine` into `@glyphide/network-policy`: `FetchPolicyError`, URL and redirect validation (`assertFetchUrlAllowed`, `assertFetchResponseUrlAllowed`), request and response header sanitization (`sanitizeRequestHeaders`, `sanitizeResponseHeaders`), response byte-limit constants (`DEFAULT_MAX_FETCH_RESPONSE_BYTES`, `MIN_MAX_FETCH_RESPONSE_BYTES`, `MAX_MAX_FETCH_RESPONSE_BYTES`), stream cancellation, and bounded response-body reading.
- Add a direct byte-length assertion helper (`assertByteLengthAllowed`) so synchronous `XMLHttpRequest` responses in MicroPython share the exact policy error semantics used by streaming `fetch` in QuickJS.
- Update `@glyphide/quickjs-engine` to import the shared policy from `@glyphide/network-policy` while preserving its existing public type and constant exports.

### 3. MicroPython Sandbox Isolation, Network Policy, and Initialization Validation (`@glyphide/micropython-engine`)

- Isolate MicroPython's `import js` at the PyScript bridge root during engine initialization:
  - Load the MicroPython runtime first.
  - Install the Python HTTP Host Bridge (`urequests`, `requests`, `urllib.request`) by binding a temporary bridge callable, capturing it inside the Python closure, and deleting the global binding in a `finally` block.
  - Replace the PyScript bridge root reference (`proxy_js_ref[0]`) with an empty frozen null-prototype object and remove `globalThis` from `proxy_js_ref_map` so `import js` exposes zero host properties and cannot traverse back to `globalThis`.
  - Remove the previous partial `globalThis` deletion loop and host-API capture/restore mutations, since guest Python can no longer read host `globalThis`.
- Enforce `@glyphide/network-policy` inside the JavaScript callable backing MicroPython's HTTP Host Bridge (not only in Python wrapper code), so Python introspection cannot bypass checks:
  - Validate the request URL before opening the request.
  - Sanitize outgoing request headers and strip blocked credential headers.
  - Force `withCredentials = false` on the underlying `XMLHttpRequest`.
  - Clamp optional request timeouts to the adapter's configured execution timeout.
  - Validate the final redirected `responseURL` after the request completes.
  - Enforce `maxFetchResponseBytes` on both `Content-Length` (when present) and the UTF-8 byte length of the response text before returning data to Python WebAssembly.
  - Strip blocked response headers (`Set-Cookie`, `Set-Cookie2`) before returning headers to Python.
- Extend MicroPython engine configuration with constructor-only `allowPrivateNetwork` (default `false`, never read from JSON-RPC `ENGINE.INIT` parameters) and `maxFetchResponseBytes` (default 4 MB).
- Validate all MicroPython Engine Parameters (`timeout`, `memoryLimit`, `maxOutputMemory`, `maxFetchResponseBytes`) on `ENGINE.INIT` before mutating active adapter state, and echo confirmed limits in the initialization response.
- Mirror the QuickJS test worker factory pattern for MicroPython so local HTTP integration tests explicitly opt into constructor-level private-network access.

### 4. Streaming URL Decompression Cap (`@glyphide/url-migration`)

- Define and export a maximum decompressed payload constant of 512 KB (`MAX_DECOMPRESSED_BYTES`).
- Replace unbounded synchronous inflation in `decodePayload` with streaming inflation that tracks accumulated output bytes on every chunk and aborts immediately when the byte count exceeds 512 KB, returning `null` without allocating multi-megabyte buffers.

### 5. QuickJS Prelude Primordial Hygiene (`@glyphide/quickjs-engine`)

- Audit all QuickJS guest preludes (console AST serializer, web APIs lifecycle, `fetch` APIs, and utility APIs) and capture all referenced built-in primordials (including `Object.prototype.toString`, `Array.prototype.push`, `Reflect.apply`, `Object.keys`, `Object.getOwnPropertyNames`, `Object.getOwnPropertySymbols`, `JSON.stringify`, `String.prototype.slice`, and `String.prototype.charCodeAt`) before user code executes, using null-prototype maps for internal lookup tables.
- Remove the artificial `Object.prototype` freeze and `globalThis.Function` / `globalThis.eval` shadowing from QuickJS initialization so standard JavaScript executes naturally inside WebAssembly linear memory while Host Bridges remain immune to guest prototype pollution.

### 6. Build-Only Production Content Security Policy (`@glyphide/editor`)

- Add a production-only Vite HTML transform plugin (`apply: "build"`) that injects a `<meta http-equiv="Content-Security-Policy">` tag into the built index document without affecting development hot module replacement.
- Enforce `default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `style-src 'self' 'unsafe-inline'` (required for anti-FOUC inline styles and CodeMirror dynamic style injection), `worker-src 'self'`, `img-src 'self' data: blob:`, `font-src 'self'`, `connect-src 'self' https: http:`, `object-src 'none'`, and `base-uri 'self'`.
- Treat zero functional regressions and zero browser CSP violations as a hard release gate for this directive set.

### 7. Real-Browser Security E2E Gate and CI Integration (`@glyphide/editor` and CI)

- Add a dedicated Chromium Playwright security specification executing against the production preview build.
- Add a dedicated pull-request CI job (`E2E Security`) that builds the workspace, caches Playwright Chromium, and executes the Playwright security specification on every pull request.
- Add a root convenience script (`test:e2e:security`) for running the browser security suite locally on demand, while keeping Playwright outside `lefthook`.

---

## Testing Decisions

### What Makes a Good Security Test Here

- Test observable external behavior at the highest realistic boundary, never internal helper mechanics or private state.
- Fail closed on every failure mode: never swallow unexpected errors, never use identical secure and vulnerable markers, and never accept a generic error (such as missing `XMLHttpRequest` in Node) as proof of a policy block.
- Assert negative effects directly whenever possible (for example, zero calls reaching an `XMLHttpRequest` spy or zero outbound browser requests observed by Playwright route interception).
- Keep zero skipped tests in the Node security suite. Scenarios that require real browser Web Worker preemption belong in Playwright instead of skipped Vitest blocks.

### Modules Tested and Verification Seams

Testing stays anchored to three existing, high-level seams with zero new production test hooks:

1. **Pure package contract seam (`@glyphide/network-policy` and `@glyphide/url-migration`):**
   - Test URL, IPv4/IPv6, redirect, header sanitization, and byte-cap contracts directly through exported functions.
   - Test decompression bomb rejection (for example, a 2 MB repeated payload compressed to a few kilobytes returning `null`) alongside existing `fast-check` round-trip fuzzing up to 512 KB.
2. **`EngineOrchestrator` + `DirectTransport` seam (`@glyphide/integration-tests`, Vitest `security` project):**
   - Test both `QuickJSEngineAdapter` and `MicropythonEngineAdapter` end-to-end across JSON-RPC `ENGINE.INIT`, `ENGINE.RUN`, `Reset`, and `Terminate`.
   - Use the existing constructor-only `allowPrivateNetwork` seam on both adapters for local mock-server header-stripping and byte-cap tests.
   - Use a recording `XMLHttpRequest` double on `globalThis` (matching existing MicroPython HTTP unit tests) during Node-side MicroPython network security probes to prove blocked URLs trigger policy errors with zero XHR calls opened.
   - Wrap the `createTransport` factory with a counter in the orchestrator leak probe to assert zero active Transports after `Terminate`.
   - Replace the old QuickJS `Object.prototype`/`Function`/`eval` probes with real Host Bridge integrity probes that heavily mutate guest prototypes and assert intact `console`, `fetch`, `URL`, and timer behavior plus untouched host prototypes, and assert `new Function` / indirect `eval` cannot see host globals.
   - Tighten MicroPython list-bomb and both error-recovery probes to assert explicit rejection plus clean follow-up execution.
3. **Production browser seam (`@glyphide/editor`, Playwright against `vite preview`):**
   - Verify real Dedicated Web Worker global isolation for MicroPython (`import js` empty and blocking `caches`, `indexedDB`, `BroadcastChannel`, `navigator`, `Worker`, `XMLHttpRequest`, `fetch`, `postMessage`, `Function`, `eval`, `Reflect`) and QuickJS (no host globals, dynamic `import()` rejected).
   - Intercept browser network traffic via Playwright routing to verify blocked targets never leave either Worker and that sensitive headers are stripped on intercepted public routes.
   - Verify real browser `Interrupt` (`Worker.terminate()`) and follow-up recovery on MicroPython infinite loops and dictionary memory bombs (replacing the two skipped Node tests).
   - Verify the URL Trust Gate prevents engine execution and outbound requests on shared code URLs until the user grants trust.
   - Verify zero `securitypolicyviolation` events, console errors, or page errors across editor loading, CodeMirror editing, QuickJS execution, MicroPython execution, and mocked public `fetch`.

### Prior Art in the Codebase

- Existing QuickJS network policy unit tests and local-server integration tests with constructor-only `allowPrivateNetwork: true`.
- Existing MicroPython HTTP client unit tests using a `MockXMLHttpRequest` double on `globalThis`.
- Existing `@glyphide/url-migration` `fast-check` property fuzzing tests.
- Existing Playwright Chromium smoke and error-guard tests (`attachStrictErrorGuards`, engine switching, Stop button `Interrupt` verification) running against `vite preview`.

---

## Out of Scope

- Migrating hosting away from GitHub Pages or configuring server-side HTTP response security headers (such as `frame-ancestors 'none'` or Worker-level HTTP CSP headers).
- Blocking public CORS-enabled `http:`/`https:` API requests from playground code in QuickJS or MicroPython.
- Mitigating DNS rebinding inside browser JavaScript. Browser JS cannot inspect DNS records before connecting, so CORS and browser Private Network Access remain the platform boundary.
- Changing the JSON-RPC 2.0 wire protocol contract or adding a backend execution service.
- Requiring local Chromium installation inside `lefthook` Git hooks.

---

## Further Notes

- Because `@glyphide/network-policy` is a new workspace package imported by both engines, update workspace TypeScript references, `tsdown` build configuration, and Knip public export annotations (`@public`) so `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm knip`, and `pnpm test` remain green.
- Existing MicroPython local-server integration tests must pass constructor-only `{ allowPrivateNetwork: true }` once the default network policy activates on MicroPython.
- Document GitHub Pages `<meta>` CSP limitations (no `frame-ancestors`, no propagation to same-origin module Web Workers) in the static threat model so future hosting changes know to upgrade CSP to HTTP headers.
