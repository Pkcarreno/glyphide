# Specification: QuickJS Standard Web APIs, Await-Until-Idle Lifecycle, and Fetch Security Policy

- **Scope**: `@glyphide/quickjs-engine`, `@glyphide/rpc-protocol`, `@glyphide/integration-tests`, and `apps/editor`
- **Reference**: `GLOSSARY.md`, `docs/adr/0001-quickjs-await-until-idle-execution.md`, and `docs/adr/0002-quickjs-fetch-network-policy.md`

---

## Problem Statement

JavaScript code in the QuickJS engine fails when scripts call standard browser APIs. Missing globals include `setTimeout`, `setInterval`, `clearTimeout`, `clearInterval`, `queueMicrotask`, `URL`, `Headers`, `AbortController`, `TextEncoder`, `TextDecoder`, `atob`, `btoa`, `performance.now`, `crypto`, and `structuredClone`. Every timer call throws `ReferenceError: 'setTimeout' is not defined`. The v3 engine replaced a full sandbox wrapper with bare QuickJS WebAssembly, which exposes only ECMAScript built-ins.

Four deeper runtime gaps also affect existing injected APIs:

1. **Premature run completion and unguarded async work.** `ENGINE.RUN` resolves right after synchronous evaluation and removes the QuickJS interrupt handler before async callbacks run. The editor hides the Stop button during active async work. Auto-run can trigger `Reset` during an active request. An infinite loop inside a `fetch` callback freezes the worker permanently despite the configured timeout.
2. **Unsafe `fetch` handle lifetimes and missing network policy.** Calling `dispose()` during an in-flight `fetch` aborts WebAssembly inside `JS_FreeRuntime` because deferred promise handles stay alive. Calling `Reset` during an in-flight `fetch` throws `QuickJSUseAfterFree` on the disposed context and leaks handles onto the new context. `fetch` also rejects with plain strings instead of `Error` objects, crashes with internal host errors when called without arguments, exposes only four response fields, and lacks URL, header, or size protections. All six QuickJS network security probes stay skipped because of the runtime abort.
3. **Silent async errors.** Exceptions inside promise chains, `async` functions, and microtasks vanish without console output. The adapter ignores pending-job errors and unhandled rejections.
4. **Console edge-case defects.** Logging an invalid `Date` throws `RangeError: Date value is NaN`. Logging `NaN`, `Infinity`, or `-Infinity` inside objects or arrays turns those values into `null` during JSON serialization. Standard `console.dir` is missing.

---

## Solution

Upgrade the QuickJS engine to a standard browser execution environment with thin Host Bridges, an await-until-idle lifecycle, and a strict default `fetch` network policy:

1. **Await-until-idle execution lifecycle with context-generation tracking.** Keep `ENGINE.RUN` active until all scheduled timers, intervals, and in-flight `fetch` calls settle, or until one wall-clock deadline expires. Track every host timer, abort controller, and QuickJS handle by monotonic context generation. Clean up all handles on `Reset`, `Terminate`, and timeout cancellation before destroying the context or runtime. Re-arm the interrupt handler for every async callback. Emit uncaught async errors and unhandled promise rejections as console `error` entries without stopping unrelated pending timers.
2. **Standard Web API Host Bridges.** Inject standards-compliant `setTimeout`, `clearTimeout`, `setInterval`, `clearInterval`, `queueMicrotask`, `DOMException`, `Headers`, `AbortController`, `AbortSignal`, `Response`, `fetch`, `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `atob`, `btoa`, `performance`, `crypto`, and `structuredClone`. Delegate heavy parsing, encoding, networking, timing, and cryptography to the Worker host. Block string-code timer evaluation to preserve the no-`eval` sandbox boundary.
3. **Strict `fetch` network policy and complete `Response` surface.** Validate both initial request URLs and final redirected URLs against an `http:` and `https:` public-network policy by default. Force `credentials: "omit"` and `mode: "cors"`. Strip sensitive headers and enforce a streaming response body byte cap (default 4 MB). Reject failures with real `Error`, `TypeError`, or `SyntaxError` instances. Un-skip all six QuickJS network security probes, and expose a constructor-only non-RPC override for local integration tests.
4. **QuickJS-specific user settings and console fixes.** Expose `maxTimers` and `maxFetchResponseBytes` in the QuickJS engine configuration and editor Engine Settings dialog (QuickJS only). Fix `console` output for invalid `Date` values and non-finite numbers inside collections, and add `console.dir`.

---

## User Stories

1. As a playground user, I want `setTimeout` and `clearTimeout` globally, so that delayed callbacks run without `ReferenceError`.
2. As a playground user, I want `setInterval` and `clearInterval` globally, so that repeating timers work as in browsers.
3. As a playground user, I want extra arguments in `setTimeout` and `setInterval` forwarded to callbacks, so that standard HTML timer calls work unchanged.
4. As a playground user, I want `clearTimeout` and `clearInterval` to share one numeric ID pool starting at 1, so that timer cancellation matches HTML rules.
5. As a playground user, I want `queueMicrotask` globally, so that microtask scheduling works beside promises.
6. As a playground user, I want the editor to stay running with Stop visible during active timers or `fetch`, so that I can track progress and halt runaway intervals.
7. As a playground user, I want auto-run paused while my script awaits timers or `fetch`, so that `Reset` never cuts off async output.
8. As a playground user, I want an uncleared `setInterval` to stop cleanly at the execution timeout, so that the worker stays healthy for the next run.
9. As a playground user, I want infinite loops inside `setTimeout` or `fetch` callbacks to obey the execution timeout, so that async loops cannot freeze the worker.
10. As a playground user, I want an unresolved `new Promise(() => {})` with no active timers or `fetch` to finish right away, so that inert promises never hang until timeout.
11. As a playground user, I want an uncaught error in one timer callback to log as `error` while other timers continue, so that execution matches browser Web Workers.
12. As a playground user, I want unhandled promise rejections from `Promise.reject`, `fetch`, and `async` functions logged as `error`, so that async failures stay visible.
13. As a playground user, I want a synchronous top-level `throw` to fail immediately and cancel earlier timers or `fetch` calls, so that orphaned callbacks never fire.
14. As a playground user, I want `fetch` to accept both string URLs and `URL` instances, so that URL builders compose naturally with requests.
15. As a playground user, I want `Response` to expose `ok`, `status`, `statusText`, `url`, `redirected`, `type`, `headers`, `bodyUsed`, `text()`, `json()`, `arrayBuffer()`, and `clone()`, so that standard Fetch code works unchanged.
16. As a playground user, I want `Response` to reject a second body read unless I call `clone()` first, so that `bodyUsed` matches the Fetch standard.
17. As a playground user, I want `fetch` network, policy, and invalid-JSON failures to reject with real `Error`, `TypeError`, or `SyntaxError` instances, so that `err instanceof Error` and `err.message` work.
18. As a playground user, I want `fetch()` with zero arguments to reject with a standard `TypeError`, so that internal engine errors never leak.
19. As a playground user, I want `Headers` globally with case-insensitive `get`, `set`, `append`, `has`, `delete`, `entries`, `keys`, `values`, `forEach`, and iteration, so that HTTP header handling matches browsers.
20. As a playground user, I want `AbortController` and `AbortSignal` (`abort()` and `timeout()`) wired into `fetch`, so that I can cancel requests cleanly.
21. As a playground user, I want `URL` and `URLSearchParams` with live sync between `url.search` and `url.searchParams`, so that query editing matches browsers.
22. As a playground user, I want `TextEncoder` and `TextDecoder` globally, so that UTF-8 conversion works with `Uint8Array` and `ArrayBuffer`.
23. As a playground user, I want `atob` and `btoa` globally with `DOMException` on invalid input, so that Base64 helpers match browsers.
24. As a playground user, I want `performance.now()` with sub-millisecond timing from context creation, so that I can benchmark scripts accurately.
25. As a playground user, I want `crypto.randomUUID()` and `crypto.getRandomValues()` globally, so that random IDs and byte arrays work natively.
26. As a playground user, I want `structuredClone` supporting cycles, `Map`, `Set`, `Date`, `RegExp`, `ArrayBuffer`, typed arrays, and `Error`, so that deep cloning works without helper code.
27. As a playground user, I want `structuredClone` to throw `DOMException` (`DataCloneError`) on functions or symbols, so that clone failures follow the standard.
28. As a playground user, I want `console.log(new Date("invalid"))` to print `Invalid Date`, so that bad dates never crash execution.
29. As a playground user, I want `NaN`, `Infinity`, and `-Infinity` inside logged objects and arrays preserved, so that console inspection stays accurate.
30. As a playground user, I want `console.dir(value)` without `%s` substitution, so that pasted debugging snippets work without errors.
31. As a playground user, I want `Max Active Timers` and `Max Fetch Response (MB)` controls in QuickJS Engine Settings, so that I can tune engine limits.
32. As a MicroPython user, I want QuickJS timer and fetch settings hidden for MicroPython, so that Engine Settings shows only applicable controls.
33. As a security-conscious user, I want `setTimeout("code", 0)` and `setInterval("code", 0)` rejected with `TypeError`, so that timers cannot bypass the disabled `eval` sandbox.
34. As a security-conscious user, I want `fetch` to block non-HTTP(S) schemes, URL credentials, loopback, RFC1918, link-local, metadata, CGNAT, and IPv4-mapped IPv6 targets on initial and final URLs, so that untrusted scripts cannot probe private services.
35. As a security-conscious user, I want `fetch` to force `credentials: "omit"` and `mode: "cors"`, strip `cookie`, `authorization`, and `proxy-authorization`, and hide `set-cookie`, so that scripts cannot steal credentials.
36. As a security-conscious user, I want `fetch` to stream response bodies and abort above the byte cap, so that huge responses cannot exhaust memory.
37. As a security-conscious user, I want concurrent timers capped at `maxTimers` and fast intervals or nested timeouts clamped to 4 ms, so that timer floods cannot starve the worker.
38. As a platform maintainer, I want `Reset` and `Terminate` to cancel all timers and fetches and dispose all QuickJS handles first, so that WebAssembly never aborts in `JS_FreeRuntime` or throws `QuickJSUseAfterFree`.
39. As a security engineer, I want all six QuickJS network security probes (`R-SEC-QJS-05` to `R-SEC-QJS-10`) enabled and passing with zero skips, so that automated audits verify network defenses.

---

## Implementation Decisions

### 1. Context-Generation Async Lifecycle (`@glyphide/quickjs-engine`)

- Track a monotonic context generation counter on the QuickJS engine adapter. Increment it on `INIT`, `Reset`, and `dispose`.
- Maintain active host registries per generation for timers and `fetch` requests. Store the host timer ID, duplicated QuickJS callback handle, interval flag, and nesting depth for each timer. Store the host `AbortController` and QuickJS `QuickJSDeferredPromise` for each `fetch`.
- Implement `ENGINE.RUN` under the await-until-idle model from ADR 0001:
  - Compute one wall-clock execution deadline (`executionStartTime + timeout`) and arm `setInterruptHandler` before `evalCode`.
  - On synchronous throw in `evalCode`, cancel and dispose all async handles from that run. Flush console output, remove the interrupt handler, and reject `ENGINE.RUN` immediately.
  - Otherwise, dump the synchronous return value safely and run `executePendingJobs()`. Report any unhandled promise rejection and check whether active timers or fetches remain.
  - When no active async handles remain, flush output, clear the deadline, and resolve `ENGINE.RUN`.
  - When async handles remain, arm a host deadline timer for the remaining budget. Resolve `ENGINE.RUN` once the active async count reaches zero and microtasks drain.
  - If the wall-clock deadline fires while waiting on async work, cancel and dispose all pending timers and fetches. Flush buffered output and reject `ENGINE.RUN` with an execution timeout error while keeping the runtime healthy.
- Guard every async callback invocation:
  - Check that the captured context generation still matches the active generation. Ignore stale callbacks silently.
  - Re-arm `setInterruptHandler` against the active run deadline before entering guest code.
  - Run the callback, drain `executePendingJobs()`, flush output, remove the interrupt handler, and check for idle settlement.
  - If a callback triggers the timeout interrupt, cancel remaining async work and reject `ENGINE.RUN` with a timeout error.
  - If a callback throws a regular guest error, emit that error to the console as an `error` entry and let remaining timers continue.
- Clean up deterministically on `Reset` and `dispose`:
  - Advance the context generation first so late host resolutions become no-ops.
  - Clear every host timer and dispose its duplicated QuickJS callback handle.
  - Abort every active `fetch` controller and dispose every pending `QuickJSDeferredPromise` before calling `context.dispose()` or `runtime.dispose()`.
  - If an `ENGINE.RUN` request is still awaiting idle during `Reset`, clear its deadline timer and reject that run cleanly before recreating the context.
- Report unhandled promise rejections and uncaught microtask errors as console `error` entries:
  - Wrap guest `queueMicrotask` callbacks so thrown errors route to a host error emitter.
  - Track unhandled rejections across `Promise.prototype.then`, `Promise.reject`, and rejected top-level promises returned by `evalCode`. Emit an `error` entry when a rejection stays unhandled after microtasks drain, without failing `ENGINE.RUN`.

### 2. Standard Web API Host Bridges (`@glyphide/quickjs-engine`)

- Inject a dedicated Web API prelude during both `INIT` and `Reset`, matching the console builder pattern. Register temporary Host Bridge functions on `globalThis`, capture them inside an IIFE, and delete every internal binding before guest code runs.
- Keep `#injectSecurityPrelude()` unchanged (`Object.prototype` hardening and shadowing `Function` and `eval` with `undefined`).
- Expose these standard globals and Host Bridges:
  - **Timers and microtasks**: `setTimeout`, `clearTimeout`, `setInterval`, `clearInterval`, and `queueMicrotask`. Reject non-function timer callbacks (including strings) with `TypeError`. Share one positive integer ID counter between timeouts and intervals. Forward extra arguments to callbacks. Normalize negative or non-finite delays to `0`, clamp `setInterval` and nested `setTimeout` chains deeper than 5 levels to at least `4` ms, and throw `RangeError` at `maxTimers`.
  - **Errors and signals**: `DOMException` subclassing `Error` with standard `name`, `message`, and legacy `code`. `AbortController` and `AbortSignal` with `aborted`, `reason`, `onabort`, `addEventListener`, `removeEventListener`, `throwIfAborted()`, `AbortSignal.abort()`, and `AbortSignal.timeout()`.
  - **Fetch and HTTP**: `Headers` with case-insensitive lookup, comma-joined `append`/`get`, `set`, `has`, `delete`, `entries`, `keys`, `values`, `forEach`, and iteration. `Response` with `ok`, `status`, `statusText`, `url`, `redirected`, `type`, `headers` (`Headers` instance), `bodyUsed`, `text()`, `json()`, `arrayBuffer()`, and `clone()`. Enforce single-read `bodyUsed` semantics, and parse JSON inside guest code via `JSON.parse` so syntax errors produce native guest `SyntaxError` instances without host `evalCode`.
  - **`fetch(input, init)`**: Return a `Promise<Response>`. Reject missing arguments with `TypeError`. Accept strings or `URL` instances. Normalize `init.headers` and `init.body` (`string`, `URLSearchParams`, `ArrayBuffer`, `ArrayBufferView`), and wire `init.signal` to abort the host request.
  - **URLs and text encoding**: `URL` and `URLSearchParams` backed by Worker host `URL` parsing with live sync between `url.search` and `url.searchParams`, plus `URL.canParse()`. `TextEncoder` (`encoding`, `encode`, `encodeInto`) and `TextDecoder` (`encoding`, `fatal`, `ignoreBOM`, `decode`) bridged through `ArrayBuffer` transfer helpers. `atob` and `btoa` throwing `DOMException` (`InvalidCharacterError`) on invalid input.
  - **Timing, crypto, and cloning**: `performance` with `now()` (relative to context start) and `timeOrigin`. `crypto` with `randomUUID()` and `getRandomValues()` (enforcing integer typed arrays and the 65,536-byte quota with `QuotaExceededError`). Guest-side `structuredClone` supporting cycles, plain objects, arrays, `Date`, `RegExp`, `Map`, `Set`, `ArrayBuffer`, `DataView`, typed arrays, and `Error`, and throwing `DataCloneError` on functions or symbols.

### 3. Fetch Network Security Policy (`@glyphide/quickjs-engine`)

- Implement a pure network-policy module following ADR 0002:
  - **URL rules**: Allow only `http:` and `https:` protocols. Reject embedded username or password credentials. Unless the constructor-only `allowPrivateNetwork` option is true, reject `localhost`, `*.localhost`, `*.local`, `*.internal`, IPv4 `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.168.0.0/16`, `224.0.0.0/4`, `240.0.0.0/4`, IPv6 `::`, `::1`, `fe80::/10`, `fc00::/7`, `ff00::/8`, and IPv4-mapped IPv6 forms in both dotted-decimal and canonical hexadecimal notation (`::ffff:XXXX:YYYY`).
  - **Redirect safety**: Run host `fetch` with `redirect: "follow"`, `credentials: "omit"`, and `mode: "cors"`. Validate final `response.url` (when non-empty) with the same URL rules before reading any response bytes.
  - **Header sanitization**: Strip `cookie`, `authorization`, and `proxy-authorization` from outgoing request headers (case-insensitive). Omit `set-cookie` and `set-cookie2` from exposed response headers.
  - **Streaming body cap**: Check `Content-Length` up front when present. Stream chunks via `response.body.getReader()`, canceling the reader and aborting the host controller as soon as total bytes exceed `maxFetchResponseBytes` (default 4 MB). Keep a bounded fallback for mocked test responses without a readable stream.
  - **Error contract**: Reject every blocked request with a guest `TypeError` whose message clearly states that network policy blocked the request.
  - **Constructor-only test opt-in**: Accept `allowPrivateNetwork` exclusively in the `QuickJSEngineAdapter` constructor. Never read or apply it from `ENGINE.INIT` RPC parameters.

### 4. Configuration Contract and Editor Settings (`@glyphide/quickjs-engine`, `@glyphide/rpc-protocol`, `apps/editor`)

- Extend `QuickJSEngineConfig` with `maxTimers` (default `1024`, integer `1` to `10,000`), `maxFetchResponseBytes` (default `4 * 1024 * 1024`, `1024` to `64 * 1024 * 1024`), and constructor-only `allowPrivateNetwork` (default `false`).
- Validate `maxTimers` and `maxFetchResponseBytes` during `#handleInit` and reject invalid values with descriptive validation errors. Echo both confirmed values in the `INIT` result.
- Update the editor engine model so confirmed numeric `maxTimers` and `maxFetchResponseBytes` values round-trip cleanly alongside `timeout` and `maxOutputMemory`.
- Expose `maxTimers` (`Max Active Timers`, compact number stepper, `16` to `4096`, step `64`, default `1024`) and `maxFetchResponseBytes` (`Max Fetch Response (MB)`, compact number stepper, `1` to `64` MB, step `1`, default `4` MB with MB-to-bytes conversion) **only** on the QuickJS engine registry entry. Keep MicroPython and Mock entries unchanged.
- Measure worker bundle Brotli size via `eval:size` after implementation and adjust the `Engine Workers JS` threshold only if the combined bundle exceeds `35 kB`.

### 5. Console AST and Serialization Fixes (`@glyphide/quickjs-engine`, `apps/editor`)

- Guard `Date` tokenization against invalid dates (`Number.isNaN(value.getTime())`) and emit `{ type: "date", value: "Invalid Date" }` instead of calling `toISOString()`.
- Serialize `NaN`, `Infinity`, and `-Infinity` in the AST tokenizer as `{ type: "number", value: "NaN" | "Infinity" | "-Infinity" }` so `JSON.stringify` preserves them inside collections. Widen the `ConsoleToken` number value union so TypeScript and `ConsoleTokenView` render them cleanly.
- Add `console.dir(item)` to emit the single value without `%s` format-specifier interpolation.

---

## Testing Decisions

### Principles

- Test observable behavior at package boundaries, not private adapter methods, internal maps, or call counts.
- Reuse existing seams across the monorepo. Add zero new test-only RPC methods. Limit test-only configuration to the constructor-only `allowPrivateNetwork` option for local mock HTTP servers.

### Seams

1. **QuickJS Engine Adapter JSON-RPC Seam (`@glyphide/quickjs-engine`)**:
   - Follow prior art in the existing adapter unit suite by sending `INIT`, `RUN`, and `RESET` JSON-RPC messages and asserting responses plus decoded `ENGINE.OUTPUT_BATCH` notifications.
   - Verify every injected Web API (`setTimeout`, `clearTimeout`, `setInterval`, `clearInterval`, `queueMicrotask`, `DOMException`, `Headers`, `AbortController`, `AbortSignal`, `Response`, `fetch`, `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `atob`, `btoa`, `performance`, `crypto`, `structuredClone`), `console.dir`, invalid `Date`, and non-finite numbers inside collections.
   - Verify await-until-idle settlement and the unified execution timeout across sync and async callbacks (including infinite loops inside `setTimeout` and `fetch().then()`).
   - Verify timer limits (`maxTimers`), 4 ms clamping, rejection of string timer callbacks, uncaught timer error isolation, and unhandled promise rejection console output.
   - Verify `Reset` and `dispose` during in-flight timers and fetches with zero WebAssembly aborts and zero stale output.
   - Verify `INIT` validation and echoing of `maxTimers` and `maxFetchResponseBytes`.
   - Verify `fetch` network policy across URL schemes, IPv4/IPv6/IPv4-mapped IPv6 targets, private redirects, header stripping, streaming body cap, and `Error` instance rejections.
   - Update existing `fetch` lifecycle tests that previously asserted immediate fire-and-forget resolution before `fetch` settled.
2. **Orchestrator Integration and Security Seam (`@glyphide/integration-tests`)**:
   - Follow prior art in the QuickJS orchestrator integration, fetch integration, and security suites running real `EngineOrchestrator`, `DirectTransport`, and `QuickJSEngineAdapter`.
   - Add orchestrator integration tests for `setTimeout`, `setInterval`, `Interrupt` during an active timer, and `Reset` during in-flight async work.
   - Pass constructor-only `allowPrivateNetwork: true` in the fetch integration worker factory so functional GET, POST, status, header, and abort tests run against the local HTTP server without weakening default adapter security.
   - Remove every `it.skip` from the QuickJS network security suite so all six scenarios (`R-SEC-QJS-05` through `R-SEC-QJS-10`) run and pass in `pnpm test:security`. Add direct assertions confirming header stripping (`R-SEC-QJS-09`) and response size capping (`R-SEC-QJS-10`) independent of loopback rejection.
3. **Editor Configuration and Real-Browser E2E Seam (`apps/editor`)**:
   - Follow prior art in the engine registry tests, Engine Settings modal tests, and Playwright smoke tests.
   - Verify `maxTimers` and `maxFetchResponseBytes` descriptors exist only on QuickJS, convert MB and bytes accurately, and round-trip through Engine Settings.
   - Add a Playwright E2E test executing `setTimeout` output and interrupting an endless `setInterval` via the Stop button with zero browser console or page errors.

---

## Out of Scope

- `console.clear()` (requires a new JSON-RPC notification contract and main-thread console clear action).
- Heavy or DOM and storage Web APIs: `Blob`, `File`, `FormData`, `ReadableStream`, `WritableStream`, `TransformStream`, `Request` constructor, `WebSocket`, `EventSource`, `Worker`, `BroadcastChannel`, `localStorage`, `indexedDB`, and `crypto.subtle`.
- Changes to MicroPython globals, MicroPython async lifecycle, or MicroPython Engine Settings.
- Relaxing `#injectSecurityPrelude()` `Object.prototype` freezing (`writable: false` on prototype methods remains in place for defense in depth).
- Top-level `await` or ES module evaluation mode (QuickJS stays in global script mode to preserve stateful execution across runs).

---

## Further Notes

- **Security-first default for redirects**: Browser `fetch(..., { redirect: "manual" })` produces opaque responses across CORS and breaks public APIs that redirect. Combining `mode: "cors"`, `credentials: "omit"`, pre-flight URL checks, and post-redirect `response.url` checks protects users while keeping legitimate redirects working.
- **Orchestrator watchdog margin**: `EngineOrchestrator` arms its hard-kill watchdog at `timeout + 100 ms`. Enforcing the adapter deadline at `timeout` lets QuickJS cancel pending async work and return a clean timeout error before the orchestrator triggers a hard Worker `Interrupt`.
- **Bundle budget note**: `Engine Workers JS` currently measures `33.03 kB` Brotli against a `35 kB` ideal margin (`quickjs-worker` at `6.89 kB`, `micropython-worker` at `26.14 kB`). Standards compliance takes priority over `35 kB`. Measure via `pnpm eval:size` after implementation and adjust the worker budget only if needed.
