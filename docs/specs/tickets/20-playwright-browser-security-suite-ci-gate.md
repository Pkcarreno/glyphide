# 20: Real-Browser Playwright Security Suite and CI Gate

**What to build:**
Add a Chromium Playwright security suite in `@glyphide/editor` against the production preview build. Verify real Dedicated Web Worker isolation (MicroPython and QuickJS), browser `XMLHttpRequest` and `fetch` policy via route interception, real `Interrupt` (`Worker.terminate()`) recovery for MicroPython loops and memory bombs, and URL Trust Gate enforcement. Delete the two skipped Node MicroPython probes (`R-SEC-MP-09`, `R-SEC-MP-10`), add `test:e2e:security`, and wire an `E2E Security` CI job outside `lefthook`.

**Blocked by:**

- 15: Unified Vitest Security Project, Stdout Reporting, and Fail-Closed Suite Cleanup (#399)
- 18: MicroPython `import js` Isolation, Hardened HTTP Host Bridge, and `ENGINE.INIT` Validation (#402)
- 19: QuickJS Prelude Primordial Hygiene and Standard Guest JavaScript Support (#403)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/404

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/398

**Status:** ready-for-agent

- [ ] Chromium Playwright security tests run against the production preview build and verify MicroPython `import js` exposes zero real `WorkerGlobalScope` APIs (`indexedDB`, `caches`, `BroadcastChannel`, `navigator`, `Worker`, `XMLHttpRequest`, `fetch`, `postMessage`, `Function`, `eval`, `Reflect`) and `dir(js)` is empty.
- [ ] Playwright security tests verify QuickJS exposes no host Worker globals and rejects remote dynamic `import()`.
- [ ] Playwright route interception proves blocked targets (`127.0.0.1`, `169.254.169.254`, `10.0.0.1`, `file://`) trigger policy errors in both QuickJS and MicroPython with zero outbound requests leaving either Worker, and verifies `Cookie` and `Authorization` headers are stripped on an intercepted public HTTPS route.
- [ ] Playwright security tests verify real `Interrupt` (`Worker.terminate()`) and follow-up Python execution recovery for both a MicroPython infinite loop and a MicroPython dictionary memory bomb with zero page errors.
- [ ] Delete the two skipped Node MicroPython probes (`R-SEC-MP-09` and `R-SEC-MP-10`) so zero skipped tests remain in the Node security suite.
- [ ] Verify navigating to a shared code URL shows the Trust Gate and blocks engine init, code execution, and outbound requests until the user grants trust.
- [ ] Add a root `test:e2e:security` script and a dedicated `E2E Security` CI job with cached Playwright Chromium, keeping Playwright out of `lefthook`.
- [ ] `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm test:e2e:security` pass with zero console or page errors.
