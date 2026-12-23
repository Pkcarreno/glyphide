# 11: QuickJS Hardened `fetch` Host Bridge, `Headers`, `Response`, `AbortController`, and Network Policy

**What to build:**
Replace the legacy QuickJS `fetch` shim with standards-compliant `DOMException`, `Headers`, `AbortController`, `AbortSignal`, `Response`, and a policy-enforced `fetch` Host Bridge following ADR 0001 and ADR 0002. Integrate in-flight requests into the context-generation async registry so `Reset`, `dispose`, and timeouts clean up all `QuickJSDeferredPromise` handles without `JS_FreeRuntime` aborts or `QuickJSUseAfterFree`. Validate and echo `maxFetchResponseBytes` in `INIT`, keep `allowPrivateNetwork` constructor-only for local integration tests, and un-skip all six QuickJS network security probes.

**Blocked by:**

- 09: QuickJS Await-Until-Idle Lifecycle, Timers, and Uncaught Async Errors (#349)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/351

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/348

**Status:** completed (https://github.com/Pkcarreno/glyphide/pull/357)

- [x] Expose `DOMException`, `Headers`, `AbortController`, `AbortSignal` (`abort()` and `timeout()`), and `Response` globally after `INIT` and `Reset`, implemented inside guest JS with zero host object references exposed.
- [x] Expose `ok`, `status`, `statusText`, `url`, `redirected`, `type`, `headers` (`Headers` instance), `bodyUsed`, `text()`, `json()`, `arrayBuffer()`, and `clone()` on `Response`. Reject double consumption unless cloned, and parse JSON via guest `JSON.parse` without host `evalCode`.
- [x] Reject missing `fetch()` arguments with standard `TypeError`, accept strings or URL-like inputs, normalize `init.headers` and `init.body`, wire `init.signal` to abort the host request, and reject failures with real `Error`, `TypeError`, or `SyntaxError` instances.
- [x] Enforce default network policy on both request URL and final redirected `response.url`: allow only `http:` and `https:` without embedded credentials, and block `localhost`, `*.localhost`, `*.local`, `*.internal`, IPv4 loopback/RFC1918/link-local/metadata/CGNAT/multicast/reserved, IPv6 loopback/unspecified/link-local/ULA/multicast, and IPv4-mapped IPv6 forms (dotted-decimal and canonical hex).
- [x] Force `credentials: "omit"`, `mode: "cors"`, and `redirect: "follow"`, strip `cookie`, `authorization`, and `proxy-authorization` request headers, and omit `set-cookie` and `set-cookie2` response headers.
- [x] Stream response bodies under `maxFetchResponseBytes` (default 4 MB, validated in `INIT` for `1024` to `64 MB` and echoed in `INIT` result), aborting immediately on oversize `Content-Length` or streamed chunks.
- [x] Accept `allowPrivateNetwork` exclusively in the adapter constructor config and never from `ENGINE.INIT` RPC parameters.
- [x] Clean up in-flight fetches on `Reset`, `dispose`, and timeout with zero `JS_FreeRuntime` aborts, zero `QuickJSUseAfterFree` errors, and zero stale output, and enforce execution timeout inside `fetch().then()` callbacks.
- [x] Pass adapter unit tests, updated local-server fetch integration tests (with constructor-only `allowPrivateNetwork: true`), and all six un-skipped probes in `network-security.security.spec.ts` (`R-SEC-QJS-05` to `R-SEC-QJS-10`, plus direct non-loopback-masked assertions for header stripping and size cap).
- [x] `pnpm typecheck`, `pnpm test`, `pnpm test:security`, and `pnpm lint` pass with zero regressions.
