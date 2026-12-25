# 18: MicroPython `import js` Isolation, Hardened HTTP Host Bridge, and `ENGINE.INIT` Validation

**What to build:**
Harden `@glyphide/micropython-engine` following ADR 0002 and ADR 0004: isolate `import js` at the PyScript bridge root (`proxy_js_ref[0]` replaced with an empty frozen null-prototype object, `globalThis` removed from `proxy_js_ref_map`, and temporary bridge global deleted in `finally`), enforce full `@glyphide/network-policy` parity inside the JavaScript HTTP Host Bridge (URL and redirect checks, header stripping, `withCredentials = false`, timeout clamping, 4 MB response byte cap, constructor-only `allowPrivateNetwork`), and validate all Engine Parameters on `ENGINE.INIT`. Update local MicroPython fetch integration tests to opt into constructor-only `allowPrivateNetwork: true` and replace Node network false greens with recording `XMLHttpRequest` spy probes.

**Blocked by:**

- 15: Unified Vitest Security Project, Stdout Reporting, and Fail-Closed Suite Cleanup (#399)
- 16: Shared `@glyphide/network-policy` Package and QuickJS Migration (#400)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/402

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/398

**Status:** ready-for-agent

- [ ] Inside MicroPython, `dir(js)` returns an empty list and accessing `caches`, `indexedDB`, `localStorage`, `BroadcastChannel`, `navigator`, `Worker`, `XMLHttpRequest`, `fetch`, `postMessage`, `onmessage`, `self`, `globalThis`, `Function`, `eval`, `Reflect`, `Object`, `process`, or internal bridge bindings raises `AttributeError`.
- [ ] `urequests`, `requests`, and `urllib.request` continue to work for public `http:` and `https:` URLs through the private closed-over HTTP Host Bridge.
- [ ] Network policy enforcement runs inside the JavaScript bridge callable so Python introspection cannot bypass URL, redirect, header, or response byte-size controls.
- [ ] Blocked targets (loopback, RFC1918, cloud metadata, link-local, CGNAT, private IPv6, IPv4-mapped IPv6, non-HTTP schemes, embedded credentials) fail with policy errors before `XMLHttpRequest.open()` executes.
- [ ] Outgoing requests force `withCredentials = false`, strip `Cookie`, `Authorization`, and `Proxy-Authorization`, validate final `responseURL` after redirects, strip `Set-Cookie` and `Set-Cookie2` from responses, and reject responses exceeding `maxFetchResponseBytes`.
- [ ] `allowPrivateNetwork` is accepted only in the MicroPython adapter constructor and ignored if passed in `ENGINE.INIT` RPC parameters.
- [ ] `ENGINE.INIT` validates `timeout`, `memoryLimit`, `maxOutputMemory`, and `maxFetchResponseBytes` without poisoning prior active configuration on invalid inputs, and echoes confirmed limits.
- [ ] MicroPython local-server integration tests opt into constructor-only `allowPrivateNetwork: true`, and Node-side MicroPython network security probes use a recording `XMLHttpRequest` double proving zero calls reach `.open()` on blocked URLs and verifying header stripping, redirect blocking, and byte caps on allowed URLs.
- [ ] `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm knip`, `pnpm test`, and `pnpm test:security` pass cleanly.
