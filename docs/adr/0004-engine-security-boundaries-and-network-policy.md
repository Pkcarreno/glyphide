---
status: accepted
---

# Engine Security Boundaries, Shared Network Policy, and Three-Tier Verification

Glyphide enforces engine security through one shared network policy package (`@glyphide/network-policy`), full host-global isolation for MicroPython `import js`, primordial-safe QuickJS preludes, and a three-tier verification suite that runs inside `pnpm test` and CI without generating tracked audit files.

## Context

Glyphide executes untrusted JavaScript and Python inside browser Dedicated Web Workers on a single client-side origin (`https://glyphide.com`). An earlier security test suite in `@glyphide/integration-tests` introduced three architectural defects documented in `docs/research/security-framework-evaluation.md`:

1. **Divergent engine defenses.** QuickJS enforced a strict `fetch` network policy (`docs/adr/0002-quickjs-fetch-network-policy.md`), while MicroPython forwarded `urequests`, `requests`, and `urllib.request` straight to synchronous `XMLHttpRequest` with no URL, header, redirect, or byte-size checks.
2. **Incomplete MicroPython sandbox isolation.** PyScript initializes `globalThis.proxy_js_ref = [globalThis, void 0]`, giving Python's `import js` full host `globalThis` access. Shadowing 9 properties on `globalThis` with `configurable: true` left `caches`, `BroadcastChannel`, `navigator.storage`, `postMessage`, `Function`, `eval`, and `__micropython_fetch_sync` exposed and allowed property restoration through `Reflect.deleteProperty` or `WorkerGlobalScope.prototype`.
3. **Misaligned QuickJS prelude and brittle test reporting.** QuickJS froze `Object.prototype` and shadowed `globalThis.Function` and `globalThis.eval` inside WebAssembly linear memory, which added no host isolation while breaking valid JavaScript snippets. Meanwhile, `security-reporter.ts` mutated a tracked file (`docs/security/audit-2026-07.md`), exited `0` on `SIGABRT` and uncaught errors, hid two skipped tests, and masked seven MicroPython false greens because tests ran only in Node.js.

## Decision

Adopt four architectural boundaries across the monorepo:

1. **Extract `@glyphide/network-policy` as a zero-dependency workspace package.** Move URL validation, redirect URL validation, request and response header sanitization, response byte-limit constants, and bounded body reading into `packages/network-policy`. Both `@glyphide/quickjs-engine` and `@glyphide/micropython-engine` depend on this package so both engines enforce identical defaults, including the constructor-only `allowPrivateNetwork` override for local tests.
2. **Isolate MicroPython `import js` at the bridge root.** After `installHttpClient` binds a private policy-enforced callable inside the Python HTTP shim closure, delete `globalThis.__micropython_fetch_sync` and replace `globalThis.proxy_js_ref[0]` with an empty frozen null-prototype object (`Object.freeze(Object.create(null))`), also clearing `globalThis` from `proxy_js_ref_map`. Enforce the shared network policy inside the JS bridge callable so Python introspection cannot bypass it.
3. **Protect QuickJS host bridges with primordial capture instead of breaking guest JavaScript.** Remove the `Object.prototype` freeze and `globalThis.Function` / `globalThis.eval` shadowing from `QuickJSEngineAdapter`. Capture all built-in primordials inside `console-ast-builder.ts`, `web-apis-prelude.ts`, `fetch-apis-prelude.ts`, and `utility-apis-prelude.ts` before guest code executes, and test host-bridge resilience against guest prototype pollution.
4. **Unify security verification into three fail-closed tiers with stdout reporting.**
   - **Tier 1 (Unit):** Package-colocated security unit tests in `@glyphide/network-policy`, `@glyphide/quickjs-engine`, `@glyphide/micropython-engine`, `@glyphide/url-migration`, and `@glyphide/rpc-protocol`.
   - **Tier 2 (Integration):** Vitest `test.projects` inside `packages/integration-tests/vitest.config.ts` (`integration` and `security` projects), running inside `pnpm test` with native Vitest stdout reporters (`default` locally and `github-actions` in CI). Delete `vitest.security.config.ts`, `security-reporter.ts`, and `docs/security/audit-2026-07.md`. Keep `pnpm test:security` only as a CLI filter alias (`vitest run --project security`).
   - **Tier 3 (Real Browser):** Playwright `apps/editor/e2e/security.spec.ts` verifying real Chromium Dedicated Worker isolation, real `XMLHttpRequest` and `fetch` blocking, real `Worker.terminate()` preemption for synchronous MicroPython loops and memory bombs, URL trust-gate enforcement, and zero production CSP violations. Run this spec in a dedicated CI job in `.github/workflows/precheck.yml` and keep Playwright outside `lefthook`.

## Considered Options

- **Place network policy inside `@glyphide/rpc-protocol`**: Rejected because `@glyphide/rpc-protocol` owns engine-agnostic JSON-RPC 2.0 contracts only. Mixing HTTP and SSRF validation into it blurs package boundaries.
- **Keep `test:security` as a separate Turborepo task with a custom stdout reporter**: Rejected because separate task inputs drifted from test imports, Vitest `test.projects` already runs `happy-dom` and `node`/`forks` side by side in one `pnpm test` command, and native Vitest reporters provide PR annotations without custom maintenance.
- **Keep `Object.prototype` frozen and block `Function.prototype.constructor` in QuickJS**: Rejected because QuickJS runs inside WebAssembly linear memory and cannot reach host Worker APIs through `eval`, `Function`, or guest prototypes. Breaking standard JavaScript hurts playground utility without closing a real escape vector.
- **Disable outbound HTTP completely in MicroPython**: Rejected because Glyphide intentionally supports `urequests`, `requests`, and `urllib.request` for public APIs, matching QuickJS `fetch` parity under ADR 0002.

## Consequences

- Both execution engines share one network policy implementation and one set of response-size and header rules (`docs/adr/0002-quickjs-fetch-network-policy.md` remains the normative policy definition, now shared by MicroPython).
- MicroPython guest code can no longer inspect or mutate host Worker globals via `import js`, while `urequests`, `requests`, and `urllib.request` keep working through the hardened bridge.
- `pnpm test`, `lefthook` (`pre-commit` and `pre-push`), and CI execute unit, integration, and Node security tests in one fail-closed run without mutating tracked files.
- Real browser worker boundaries and synchronous MicroPython termination are verified in Chromium on every PR without slowing down local Git hooks.
- Implementation details and migration steps live in `docs/specs/security-framework-redesign-spec.md`, and living invariants live in `docs/security/threat-model.md`.
