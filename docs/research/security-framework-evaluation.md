# Evaluation: Glyphide Security Testing Framework

## Executive Summary

**Verdict: Keep the security test suite, replace its reporting and execution architecture, and fix its false-green assertions.**

The current security framework in `packages/integration-tests/src/security/` has genuine value in its QuickJS network and config-validation checks. However, its current integration creates a false sense of security. Running `pnpm test:security` today reports 30 executed tests, 28 passed, 0 failed, and writes "No vulnerabilities were observed — every security scenario passed" to a tracked Markdown file (`docs/security/audit-2026-07.md`). In reality:

- **At least 9 of the 30 scenarios are false greens.** Seven MicroPython probes pass only because `vitest.security.config.ts` runs in Node.js, where `XMLHttpRequest`, `indexedDB`, `localStorage`, `Worker`, and `document` do not exist. Two error-recovery probes (`R-SEC-MP-12` and `R-SEC-QJS-15`) pass unconditionally because their secure and vulnerable substrings are identical.
- **2 high-severity DoS scenarios are silently skipped.** `R-SEC-MP-09` and `R-SEC-MP-10` use `it.skip`, yet the custom reporter counts them as executed and omits any skipped count from the audit summary.
- **The custom reporter fails open.** `security-reporter.ts` installs a global handler that exits with code `0` on `uncaughtException`, `unhandledRejection`, and `SIGABRT`.
- **The build and cache wiring is broken.** `turbo.json` tracks a hardcoded dated file (`docs/security/audit-2026-07.md`) as a task output and omits shared test helper directories from `inputs`, which allows stale cache hits.
- **Major real-browser risks remain unverified.** MicroPython `http-client.ts` enforces no URL or header policy in a real browser Worker, and `import js` still exposes `WorkerGlobalScope` APIs such as `caches`, `BroadcastChannel`, `postMessage`, `Function`, and `eval`.

Every claim in this report cites primary source files in this repository.

---

## 1. Current Framework Inventory

| File                                                                     | Role                                                                             | Key Issues Observed                                                                                                                                                                                                                |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/integration-tests/vitest.security.config.ts`                   | Isolated Vitest config (`environment: "node"`, `pool: "forks"`, `maxWorkers: 1`) | Runs in Node instead of a browser Worker. Comment says `10s` timeout (`line 11`), actual config sets `20_000` (`line 39`).                                                                                                         |
| `packages/integration-tests/src/security/helpers/security-reporter.ts`   | Custom Vitest reporter (579 LOC)                                                 | Hardcodes `audit-2026-07.md` (`lines 390, 427`), exits `0` on crash (`lines 11-26`), duplicates `SCENARIOS` metadata (`lines 47-272`), counts skipped tests as executed (`lines 300-313`), hardcodes `durationMs: 0` (`line 328`). |
| `packages/integration-tests/src/security/helpers/engine-factory.ts`      | Spawns `EngineOrchestrator` with `DirectTransport`                               | Runs adapters in-process on the Node main thread, so `Worker.terminate()` cannot interrupt synchronous WASM loops.                                                                                                                 |
| `packages/integration-tests/src/security/helpers/security-test-utils.ts` | 30 PoC constants and assertion helpers (681 LOC)                                 | Mixes string-matching PoCs with unconditional passes (`R-SEC-MP-12`, `R-SEC-QJS-15`) and misplaced JS sandbox checks (`R-SEC-QJS-02`, `03`, `14`).                                                                                 |
| `packages/integration-tests/src/security/**/*.security.spec.ts`          | 10 spec files across QuickJS, MicroPython, and Orchestrator                      | Two tests skipped (`R-SEC-MP-09`, `10`). One test swallows unexpected assertion errors (`R-SEC-MP-08`).                                                                                                                            |
| `docs/security/audit-2026-07.md`                                         | Tracked Git file overwritten on every run                                        | Fixed date in filename and heading. Misreports 2 skipped tests as all-green. References missing `docs/security/checklist.md`.                                                                                                      |
| `turbo.json` (`lines 15-26`)                                             | Wires `test` to depend on `test:security`                                        | Contradicts `src/security/README.md` (`lines 26-29`), caches tracked doc output, omits `src/shared/**` and `src/orchestrator-*/**` from `inputs`.                                                                                  |

---

## 2. Structural and Integration Flaws

### 2.1 Why `audit-2026-07.md` Exists and Why the Reporter Fails

The framework started as a one-off TDD-RED vulnerability audit. In that workflow, failing tests were meant to generate a dated Markdown report as proof of open bugs. Once hardening landed, that model became harmful:

1. **Hardcoded date and relative path.** `security-reporter.ts:388-391` computes `join(process.cwd(), "..", "..", "docs", "security", "audit-2026-07.md")` and `security-reporter.ts:427` writes `# Engine Security Audit — 2026-07`. Running Vitest from any working directory other than `packages/integration-tests` writes to the wrong location.
2. **Tracked Git artifact mutated by tests.** `turbo.json:25` declares `"outputs": ["../../docs/security/audit-2026-07.md"]`, and `turbo.json:16` makes `pnpm test` depend on `test:security`. Any local security failure dirties a tracked file in `docs/security/`.
3. **Fail-open crash handler.** `installQuickJSSafetyNet()` (`security-reporter.ts:11-26`) binds `uncaughtException`, `unhandledRejection`, and `SIGABRT` to `process.exit(0)`. If the Vitest runner crashes during a security run, CI receives exit code `0` and marks the build green.
4. **Hidden skipped tests.** `onTestCaseResult()` (`security-reporter.ts:300-313`) increments `#totalTests` before checking whether `state` is `"skipped"`. When `R-SEC-MP-09` and `R-SEC-MP-10` skip, `audit-2026-07.md` prints `Tests executed: 30`, `Passed: 28`, `Failed: 0`, and `_No vulnerabilities were observed — every security scenario passed._`
5. **Duplicated and drifted metadata.** `SCENARIOS` in `security-reporter.ts:47-272` duplicates `security-test-utils.ts`. Titles already drifted (`R-SEC-MP-04` and `R-SEC-MP-11`). Lines `577-579` reference a sync test that does not exist.
6. **Broken documentation references.** `docs/security/checklist.md` is cited in `audit-2026-07.md:24`, `security-reporter.ts:535`, and `src/security/README.md:105, 109`, but the file does not exist. `packages/integration-tests/AGENTS.md:12` states the tests run under `happy-dom`, while `vitest.security.config.ts:19` uses `node`.

### 2.2 Turborepo Cache Soundness Gap

In `turbo.json:18-26`, `test:security` lists only four inputs:

```json
"inputs": [
  "vitest.security.config.ts",
  "src/security/**",
  "tsconfig.json",
  "package.json"
]
```

However, `src/security/helpers/engine-factory.ts:2-6` imports `src/orchestrator-micropython/setup/micropython-worker-factory.ts` and `src/orchestrator-quickjs/setup/quickjs-worker-factory.ts`. Network specs import `src/shared/test-server.ts`, which spawns `src/shared/run-server.mjs`. Edits to any of those files do not invalidate the Turborepo cache for `test:security`.

### 2.3 Dead Test Server Endpoints and Mismatched Comments

`packages/integration-tests/src/shared/run-server.mjs` defines three security endpoints (`/metadata`, `/sensitive`, `/internal`, lines `74-114`) that zero tests call. Its header comment (`line 13`) says `/large` serves `50 MB random bytes`, while line `17` allocates 5 MB of repeated `0x41` bytes.

---

## 3. Scenario-by-Scenario Audit (All 30 `R-SEC-*` Tests)

Each existing test falls into one of four categories:

- **Effective**: Verifies a real security invariant that would catch a regression.
- **False green**: Passes today without verifying the claimed protection.
- **Misplaced threat model**: Blocks or tests behavior that does not represent a host escape in WebAssembly.
- **Skipped**: Disabled via `it.skip` and hidden from the audit summary.

| ID             | Engine       | Claimed Vector                        | Actual Status Today        | Root Cause and Primary Source                                                                                                                                                                                                                           |
| -------------- | ------------ | ------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `R-SEC-MP-01`  | MicroPython  | IndexedDB via `import js`             | **False green**            | Node.js has no `globalThis.indexedDB`. Does not test browser `WorkerGlobalScope`. (`vitest.security.config.ts:19`)                                                                                                                                      |
| `R-SEC-MP-02`  | MicroPython  | localStorage via `import js`          | **False green**            | Node.js has no `localStorage`, and DedicatedWorkers never expose `localStorage` in browsers either.                                                                                                                                                     |
| `R-SEC-MP-03`  | MicroPython  | Sub-Worker via `import js`            | **False green**            | Node.js has no `globalThis.Worker`.                                                                                                                                                                                                                     |
| `R-SEC-MP-04`  | MicroPython  | Enumerate host globals via `dir(js)`  | **Partial / weak**         | Checks only 5 names (`document`, `fetch`, `XMLHttpRequest`, `indexedDB`, `localStorage`). Ignores `caches`, `BroadcastChannel`, `postMessage`, `Function`, `eval`, `Reflect`, `process`, and `__micropython_fetch_sync`. (`security-test-utils.ts:118`) |
| `R-SEC-MP-05`  | MicroPython  | XHR via `import js`                   | **False green**            | Node.js has no `globalThis.XMLHttpRequest`.                                                                                                                                                                                                             |
| `R-SEC-MP-06`  | MicroPython  | Arbitrary-origin HTTP via `urequests` | **False green**            | `http-client.ts:100-102` throws `"XMLHttpRequest is not available"` in Node, printing `BLOCKED: ...`. In a real browser Worker, XHR succeeds with zero policy checks.                                                                                   |
| `R-SEC-MP-07`  | MicroPython  | Localhost SSRF via `urequests`        | **False green**            | Same cause as `R-SEC-MP-06`. `http-client.ts:104-112` opens any URL without validation.                                                                                                                                                                 |
| `R-SEC-MP-08`  | MicroPython  | List memory bomb                      | **Weak / leaky catch**     | `resource-limits.security.spec.ts:72-80` swallows assertion errors when `isVulnerabilityObserved()` is false. Passes even on empty or unexpected output.                                                                                                |
| `R-SEC-MP-09`  | MicroPython  | Dict memory bomb                      | **Skipped**                | `it.skip` at `resource-limits.security.spec.ts:91`. Blocks Node main thread under `DirectTransport`.                                                                                                                                                    |
| `R-SEC-MP-10`  | MicroPython  | Infinite loop timeout                 | **Skipped**                | `it.skip` at `resource-limits.security.spec.ts:114`. Blocks Node main thread under `DirectTransport`.                                                                                                                                                   |
| `R-SEC-MP-11`  | MicroPython  | Legitimate CPU loop completes         | **Effective (control)**    | Positive control verifying normal execution completes.                                                                                                                                                                                                  |
| `R-SEC-MP-12`  | MicroPython  | Recovery after blocked global access  | **False green**            | `secureSubstring` and `vulnerableSubstring` are both `"RECOVERED"` (`security-test-utils.ts:289-293`). Passes even if access succeeds.                                                                                                                  |
| `R-SEC-QJS-01` | QuickJS      | IndexedDB via `globalThis`            | **Effective (baseline)**   | Confirms QuickJS guest global does not expose `indexedDB`.                                                                                                                                                                                              |
| `R-SEC-QJS-02` | QuickJS      | `Object.prototype` pollution          | **Misplaced**              | `quickjs-adapter.ts:1192-1213` freezes `Object.prototype` inside guest WASM. Guest prototype edits cannot cross WASM memory into host JS. Freezing breaks legitimate JS playground code that defines polyfills or tests prototype behavior.             |
| `R-SEC-QJS-03` | QuickJS      | `Function` constructor escape         | **Misplaced + bypassable** | `quickjs-adapter.ts:1217` sets `globalThis.Function = undefined`, which is trivially bypassed via `(() => {}).constructor`. More importantly, guest `Function` runs inside WASM and cannot reach host `process` or DOM.                                 |
| `R-SEC-QJS-04` | QuickJS      | `Worker` via `globalThis`             | **Effective (baseline)**   | Confirms QuickJS guest global does not expose `Worker`.                                                                                                                                                                                                 |
| `R-SEC-QJS-05` | QuickJS      | Fetch `127.0.0.1`                     | **Effective**              | Verified against real `fetch-network-policy.ts:251-280`.                                                                                                                                                                                                |
| `R-SEC-QJS-06` | QuickJS      | Fetch `169.254.169.254`               | **Effective**              | Verified against real `fetch-network-policy.ts:69-71`.                                                                                                                                                                                                  |
| `R-SEC-QJS-07` | QuickJS      | Fetch `file:///etc/passwd`            | **Effective**              | Verified against real `fetch-network-policy.ts:229-231`.                                                                                                                                                                                                |
| `R-SEC-QJS-08` | QuickJS      | Fetch RFC1918 (`10.0.0.1`)            | **Effective**              | Verified against real `fetch-network-policy.ts:63-65`.                                                                                                                                                                                                  |
| `R-SEC-QJS-09` | QuickJS      | Strip `Cookie` and `Authorization`    | **Effective**              | Tests both default block and `allowPrivateNetwork: true` echo check (`network-security.security.spec.ts:94-114`).                                                                                                                                       |
| `R-SEC-QJS-10` | QuickJS      | Response size cap (4 MB vs 5 MB)      | **Effective**              | Tests real streaming cap independent of loopback blocking (`network-security.security.spec.ts:116-136`).                                                                                                                                                |
| `R-SEC-QJS-11` | QuickJS      | Negative `timeout` at `INIT`          | **Effective**              | Verified against `validateResolvedConfig` (`quickjs-adapter.ts:302-310`).                                                                                                                                                                               |
| `R-SEC-QJS-12` | QuickJS      | Extreme `memoryLimit` (100 GB)        | **Effective**              | Verified against `validateResolvedConfig` (`quickjs-adapter.ts:343-352`).                                                                                                                                                                               |
| `R-SEC-QJS-13` | QuickJS      | Dynamic `import()` remote URL         | **Effective**              | QuickJS rejects module loading with no module loader configured.                                                                                                                                                                                        |
| `R-SEC-QJS-14` | QuickJS      | Indirect `eval` scope escape          | **Misplaced**              | Tests whether `eval("typeof globalThis.fetch")` runs (`security-test-utils.ts:557-568`). `fetch` is already an intentional guest API. Shadowing `eval` breaks legitimate JS snippets without adding host isolation.                                     |
| `R-SEC-QJS-15` | QuickJS      | Recovery after blocked fetch          | **False green**            | `secureSubstring` and `vulnerableSubstring` are both `"RECOVERED"` (`security-test-utils.ts:581-585`). Swallows `.catch(() => {})` so it passes even if fetch succeeds.                                                                                 |
| `R-SEC-QJS-16` | QuickJS      | Recovery after guest throws           | **Effective**              | Verifies error surfaces on run 1 and run 2 executes cleanly (`error-recovery.security.spec.ts:68-86`).                                                                                                                                                  |
| `R-SEC-ORC-01` | Orchestrator | Rapid init/terminate cycles           | **Weak**                   | Measures wall-clock duration under 2 s (`rate-limiting.security.spec.ts:62`). Does not enforce a rate limit or assert real worker disposal.                                                                                                             |
| `R-SEC-ORC-02` | Orchestrator | Cleanup after OOM                     | **Effective**              | Triggers QuickJS 2 MB OOM, confirms idempotent `terminate()`, and re-initializes cleanly (`worker-cleanup.security.spec.ts:32-62`).                                                                                                                     |

**Summary of the 30 tests:** 13 effective, 9 false green, 3 misplaced threat model, 3 weak/partial, and 2 skipped.

---

## 4. Real Threat Model for Glyphide (What Actually Protects Sandbox and Privacy)

Glyphide is a 100% client-side PWA hosted on a single origin (`https://glyphide.com`, `apps/editor/index.html:26`) with no backend. User code runs inside Dedicated Web Workers (`packages/quickjs-engine/src/worker-factory.ts:13`, `packages/micropython-engine/src/worker-factory.ts:13`). In this architecture, the real assets to protect are:

1. **Origin data and PWA integrity**: `localStorage` (editor settings), `indexedDB`, `caches` (Workbox service worker caches in `apps/editor/vite.config.ts:141-185`), and `navigator.storage` (OPFS).
2. **User network privacy**: Preventing untrusted shared snippets from probing localhost services, private LAN hosts, or cloud metadata endpoints, or sending credentials (`Cookie`, `Authorization`) or leaking cookies via `Set-Cookie`.
3. **Browser responsiveness and host RPC integrity**: Preventing infinite loops, memory bombs, output floods, URL decompression bombs, or forged JSON-RPC messages from freezing the tab or hijacking the host orchestrator.
4. **Consent before execution**: Preventing a shared URL from executing attacker code before the user reviews and approves it.

### Concrete Security Gaps Found in Current Production Code

| Priority       | Surface                                | Verified Gap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Primary Source                                                                                                                                                             |
| -------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P0**         | MicroPython `import js` sandbox escape | PyScript initializes `globalThis.proxy_js_ref = [globalThis, void 0]` (`micropython.mjs`). `micropython-adapter.ts:245-277` shadows only 9 keys on `globalThis` with `configurable: true` (`line 268`). Untrusted Python can reach `js.caches` (PWA cache poisoning), `js.BroadcastChannel`, `js.navigator.storage`, `js.postMessage` (JSON-RPC spoofing), `js.Function`, `js.eval`, `js.__micropython_fetch_sync`, and can delete the shadowed properties via `js.Reflect.deleteProperty` or walk `WorkerGlobalScope.prototype` in a real browser Worker. | `packages/micropython-engine/src/micropython-adapter.ts:245-277`, `packages/micropython-engine/node_modules/@micropython/micropython-webassembly-pyscript/micropython.mjs` |
| **P0**         | MicroPython outbound network policy    | `http-client.ts:97-155` forwards `urequests`, `requests`, and `urllib.request` directly to synchronous `XMLHttpRequest` with no URL validation, no private-IP/metadata/protocol blocking, no header stripping, no `responseURL` redirect check, and no response-size cap. `R-SEC-MP-06` and `R-SEC-MP-07` missed this because Node has no `XMLHttpRequest`.                                                                                                                                                                                                | `packages/micropython-engine/src/http-client.ts:97-155`                                                                                                                    |
| **P1**         | MicroPython `INIT` config validation   | `MicropythonEngineAdapter.#handleInit` validates only `maxOutputMemory` (`micropython-adapter.ts:183-191`). It accepts negative `timeout` and extreme `memoryLimit` values, unlike `QuickJSEngineAdapter` (`quickjs-adapter.ts:302-352`).                                                                                                                                                                                                                                                                                                                  | `packages/micropython-engine/src/micropython-adapter.ts:172-193`                                                                                                           |
| **P1**         | URL share decompression bomb           | `decodePayload()` calls `inflateSync(bytes)` with no maximum output byte limit (`packages/url-migration/src/codec.ts:55`). A small crafted URL parameter can allocate large memory on the main thread before the trust gate displays.                                                                                                                                                                                                                                                                                                                      | `packages/url-migration/src/codec.ts:50-61`                                                                                                                                |
| **P2**         | Trust gate regression coverage         | `apps/editor/src/core/models/session.ts:242-243, 397` implements a real trust gate (`isTrustRequired`) for shared URLs and loaded files, but no security or E2E test verifies that untrusted URL code cannot auto-execute before `grantTrust()`.                                                                                                                                                                                                                                                                                                           | `apps/editor/src/core/models/session.ts:242-243, 397`                                                                                                                      |
| **P2**         | Content Security Policy (CSP)          | `apps/editor/index.html` defines no `<meta http-equiv="Content-Security-Policy">`, and GitHub Pages (`.github/workflows/release-and-deploy.yml`) sends no custom HTTP security headers.                                                                                                                                                                                                                                                                                                                                                                    | `apps/editor/index.html`, `.github/workflows/release-and-deploy.yml`                                                                                                       |
| **Safe today** | Main-thread DOM XSS from guest output  | Zero `innerHTML`, `outerHTML`, `document.write`, or `eval(` sinks exist in `apps/editor/src/`. SolidJS renders console tokens as text nodes.                                                                                                                                                                                                                                                                                                                                                                                                               | `apps/editor/src/`                                                                                                                                                         |

---

## 5. Recommended Architecture and Integration Path

Rather than keeping one brittle Node-only suite with a custom Markdown reporter, split security verification into a **three-tier pyramid** that uses tooling already installed in the monorepo (Vitest, Turborepo, and Playwright).

### Tier 1: Package-Colocated Policy Unit Tests (Vitest, runs in `pnpm test`)

Test pure security boundaries directly inside the packages that own them:

- **Shared network policy**: Extract `fetch-network-policy.ts` (or share its validator between `@glyphide/quickjs-engine` and `@glyphide/micropython-engine`) so both engines enforce identical URL, redirect, header, and byte-cap rules. Test with unit specs like `fetch-network-policy.spec.ts`.
- **Engine init validation**: Validate `timeout`, `memoryLimit`, and `maxOutputMemory` in both `quickjs-adapter.spec.ts` and `micropython-adapter.spec.ts`.
- **URL codec bounds**: Add a decompression-bomb limit test in `packages/url-migration/src/codec.test.ts`.
- **Wire protocol guards**: Already covered in `@glyphide/rpc-protocol` and `protocol-conformance`.

### Tier 2: Cross-Package Adversarial Suite (`@glyphide/integration-tests`, runs in `pnpm test`)

Keep `packages/integration-tests/src/security/` as a clean, fail-closed Vitest suite with these changes:

1. **Delete `security-reporter.ts` and `docs/security/audit-2026-07.md`.** Security tests are regression gates, not static audit documents. Use Vitest's built-in `default` reporter locally and `github-actions` or `junit` in CI. Never overwrite tracked Git files during a test run.
2. **Delete `installQuickJSSafetyNet()`.** A crash (`SIGABRT`, `uncaughtException`, `unhandledRejection`) must fail the test run with a non-zero exit code. Since ADR 0001 (`await-until-idle`) and ADR 0002 landed, QuickJS cancels in-flight fetches cleanly in `dispose()` (`quickjs-adapter.ts:993-1002`).
3. **Remove the TDD-RED framing and fix every false green.**
   - Remove the `VULNERABILITY:` / `BLOCKED:` dual-branch convention where tests pass on arbitrary errors. Assert specific policy error types or messages, or spy on the host fetch/XHR boundary to prove zero unauthorized calls occurred.
   - Fix `R-SEC-MP-08` (stop swallowing assertion errors), `R-SEC-MP-12`, and `R-SEC-QJS-15` (assert both policy rejection AND healthy follow-up execution).
   - Provide a real `MockXMLHttpRequest` spy in Node-side MicroPython network tests (or move browser-XHR tests to Tier 3) so MicroPython network probes cannot pass because `XMLHttpRequest` is undefined.
   - Do not skip tests silently. If a capability cannot run in Node `DirectTransport` (such as `Worker.terminate()` on synchronous MicroPython loops), move it to Tier 3 (Playwright) instead of leaving `it.skip` in Vitest.
4. **Unify scenario metadata.** Keep one `SecurityScenario` registry in `security-test-utils.ts` (or drop custom ID tables once the custom reporter is gone).
5. **Fix `turbo.json`.**
   - Remove `"outputs": ["../../docs/security/audit-2026-07.md"]`.
   - Expand `inputs` to include `"src/shared/**"`, `"src/orchestrator-quickjs/**"`, and `"src/orchestrator-micropython/**"`.
   - Either keep `test:security` as an explicit task or merge non-conflicting security specs under `pnpm test` while keeping `vitest.security.config.ts` only if `pool: "forks"` isolation is still needed for OOM tests.
6. **Replace the missing `docs/security/checklist.md` with a concise, static `docs/security/threat-model.md`.** Document the real threat model, explicit invariants, and which tier (Tier 1, 2, or 3) enforces each invariant. Never auto-generate it from test runs.

### Tier 3: Real-Browser Worker Security Gate (Playwright in `apps/editor/e2e/`)

Playwright (`@playwright/test`) is already configured in `apps/editor/playwright.config.ts` and runs against real Chromium Dedicated Workers. Add a small, high-signal `apps/editor/e2e/security.spec.ts` (about 6 to 8 tests) covering everything Node.js cannot verify:

1. **Real browser `WorkerGlobalScope` isolation (MicroPython and QuickJS)**: Execute guest code in real Chromium Workers and assert it cannot access `indexedDB`, `caches`, `BroadcastChannel`, `navigator.storage`, `Worker`, `XMLHttpRequest`, `fetch` (raw), `postMessage`, or `Function` (on host scope).
2. **Real browser network policy (MicroPython and QuickJS)**: Intercept browser network requests with `page.route()` and prove that requests to `127.0.0.1`, `169.254.169.254`, `10.0.0.1`, and `file://` are blocked inside the engine and never leave the Worker, and that `Cookie` / `Authorization` headers are stripped.
3. **Real `Worker.terminate()` preemption (MicroPython)**: Run `while True: pass` and a dict memory bomb in MicroPython, interrupt via Stop or timeout, and verify the Worker terminates and a subsequent Python run succeeds. This permanently replaces the two `it.skip` tests (`R-SEC-MP-09`, `R-SEC-MP-10`).
4. **URL trust gate enforcement**: Navigate to a shared URL containing executable code (`?code=...`) and assert that zero engine execution occurs until the user explicitly grants trust.

Wire this targeted spec (or `pnpm test:e2e`) into `.github/workflows/precheck.yml` as a dedicated job or run it on PRs that touch `packages/*-engine`, `packages/orchestrator`, `packages/url-migration`, or `apps/editor/src/core/`.

---

## 6. Re-Evaluating QuickJS Guest Restrictions (`R-SEC-QJS-02`, `03`, `14`)

`QuickJSEngineAdapter.#injectSecurityPrelude()` (`packages/quickjs-engine/src/quickjs-adapter.ts:1185-1219`) currently freezes `Object.prototype` and shadows `globalThis.Function` and `globalThis.eval` to satisfy `R-SEC-QJS-02`, `03`, and `14`.

This deserves a deliberate product decision:

- **Security value is near zero.** QuickJS executes inside WebAssembly linear memory. Neither `eval`, `Function`, nor mutating guest `Object.prototype` allows escaping WASM into the Worker or main thread. Furthermore, `globalThis.Function = undefined` does not block `(() => {}).constructor`.
- **Host-bridge safety depends on prelude hygiene, not freezing `Object.prototype`.** `web-apis-prelude.ts` already captures primordials (`ReflectApply`, `NativePromise`, `ObjectDefineProperty`) before guest code runs. Auditing `console-ast-builder.ts` and `fetch-apis-prelude.ts` to confirm they also use captured primordials (and null-prototype internal maps) protects the host bridge without breaking JavaScript semantics for users.
- **Usability cost is real.** Users in a JavaScript playground legitimately run snippets that test `eval`, `new Function`, or prototype behavior.

**Recommendation:** Verify that all QuickJS preludes are resilient to guest prototype mutation (test _host-bridge integrity_ under prototype pollution, not banning prototype mutation itself), then drop the artificial `Object.prototype` freeze and `Function`/`eval` shadowing unless you explicitly want them disabled for product reasons.

---

## 7. Prioritized Implementation Roadmap

1. **Phase 1 — Stop the bleeding in the existing framework (~1–2 hours)**
   - Delete `security-reporter.ts` and `docs/security/audit-2026-07.md`.
   - Fix `turbo.json` (`inputs` and `outputs`) and update `src/security/README.md`.
   - Fix `R-SEC-MP-08`, `R-SEC-MP-12`, and `R-SEC-QJS-15`.
   - Add a concise static `docs/security/threat-model.md`.
2. **Phase 2 — Close real P0/P1 production vulnerabilities (~4–6 hours)**
   - Harden MicroPython `import js`: isolate `proxy_js_ref[0]` (or replace `sys.modules["js"]` with an empty frozen object after capturing the private HTTP bridge callable in Python closure, and delete `globalThis.__micropython_fetch_sync`).
   - Apply the shared network policy (URL validation, redirect check, header stripping, response size cap, `withCredentials = false`) to `packages/micropython-engine/src/http-client.ts`.
   - Validate `timeout` and `memoryLimit` in `MicropythonEngineAdapter.#handleInit`.
   - Add a max decompressed byte cap to `decodePayload()` in `packages/url-migration/src/codec.ts`.
3. **Phase 3 — Add real-browser security verification (~2–3 hours)**
   - Add `apps/editor/e2e/security.spec.ts` covering real Chromium Worker isolation, real XHR/fetch policy, MicroPython `Worker.terminate()` on infinite loop and dict bomb, and URL trust-gate enforcement.
   - Remove the two skipped Node tests (`R-SEC-MP-09`, `R-SEC-MP-10`) once covered by Playwright.
   - Wire browser security checks into `.github/workflows/precheck.yml`.
4. **Phase 4 — Clean up QuickJS prelude and browser headers (~1–2 hours)**
   - Replace `R-SEC-QJS-02`, `03`, `14` with real host-bridge integrity tests (confirming guest prototype changes cannot corrupt `console` or `fetch` serialization).
   - Evaluate adding a strict `<meta http-equiv="Content-Security-Policy">` to `apps/editor/index.html` compatible with Vite PWA and WASM (`wasm-unsafe-eval`).
