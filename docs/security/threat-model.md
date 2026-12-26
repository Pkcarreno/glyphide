# Glyphide Threat Model and Security Invariants

This is a static reference document. Security tests do not overwrite it. Update this file whenever an engine boundary, host bridge, or threat assumption changes.

---

## 1. Deployment Context and Assets

Glyphide is a 100% client-side Progressive Web App (PWA) deployed on GitHub Pages at `https://glyphide.com`. It has no backend API, no user accounts, and no server-side database. Untrusted JavaScript and Python code executes inside browser Dedicated Web Workers via WebAssembly (`@glyphide/quickjs-engine` and `@glyphide/micropython-engine`).

### Assets to Protect

1. **Origin storage and PWA integrity**: `localStorage` (editor settings), `indexedDB`, Workbox CacheStorage (`caches`), and Origin Private File System (`navigator.storage`).
2. **User network privacy**: Loopback services (`localhost`, `127.0.0.0/8`, `::1`), private LAN ranges (RFC1918, CGNAT, IPv6 ULA), cloud metadata services (`169.254.169.254`, `fe80::/10`), local filesystem schemes (`file:`), and request or response credentials (`Cookie`, `Authorization`, `Proxy-Authorization`, `Set-Cookie`).
3. **Main-thread stability and RPC integrity**: Preventing infinite loops, memory bombs, output floods, URL decompression bombs, DOM XSS, or forged JSON-RPC envelopes from freezing or hijacking the host application.
4. **User consent before execution**: Preventing code supplied via a shared URL or an imported file from executing before the user reviews and trusts it.

### Attacker Model

An attacker shares a crafted Glyphide URL (`?code=...`) or file with a victim, or convinces the victim to paste and run untrusted JavaScript or Python code in the editor.

---

## 2. Trust Boundaries

| Boundary                               | Untrusted Side                                  | Trusted Side                                                                | Isolation Mechanism                                                                                                                                                                                                                                      |
| -------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **B1: URL and File Ingress**           | URL query parameters, imported files            | Editor main thread (`@glyphide/url-migration`, `WorkspaceSession`)          | Streaming 512 KB decompression cap (`decodePayload`), explicit Trust Gate (`isTrustRequired`) before engine init or execution.                                                                                                                           |
| **B2: Main Thread ↔ Web Worker**       | Worker `postMessage` frames                     | `EngineOrchestrator` (`MessageBus`, `@glyphide/rpc-protocol/guards`)        | Strict JSON-RPC 2.0 runtime type guards, `Object.hasOwn` checks, `maxOutputMemory` cap, hard `Worker.terminate()` recovery.                                                                                                                              |
| **B3: QuickJS WASM ↔ Worker Host**     | Guest JavaScript inside QuickJS-NG WASI         | `QuickJSEngineAdapter` host bridges (`console`, timers, `fetch`, utilities) | WASI linear memory isolation (`quickjs-wasi` core `quickjs.wasm`), primordial-safe preludes, `@glyphide/network-policy`, `malloc_usable_size` memory limit with `64 KiB` OOM headroom, `256 KiB` `maxStackSize` probes, interrupt deadline, `maxTimers`. |
| **B4: MicroPython WASM ↔ Worker Host** | Guest Python inside MicroPython WASM            | `MicropythonEngineAdapter` and HTTP bridge                                  | Isolated `import js` root (`proxy_js_ref[0]` replaced with frozen null-prototype object), private closed-over HTTP callable enforcing `@glyphide/network-policy`, WASM heap limit, browser `Worker.terminate()` on timeout.                              |
| **B5: Main-Thread Rendering**          | Console tokens, stdout/stderr, project metadata | SolidJS UI (`apps/editor`)                                                  | Text-node rendering (zero `innerHTML` / `eval` sinks) and production `<meta http-equiv="Content-Security-Policy">` defense-in-depth.                                                                                                                     |

---

## 3. Security Invariants Matrix

Every invariant maps to an enforcement owner and at least one automated verification tier:

- **Tier 1**: Package-colocated unit tests (`pnpm test`).
- **Tier 2**: Cross-package adversarial integration tests in `packages/integration-tests` (`pnpm test` / `pnpm test:security`).
- **Tier 3**: Real Chromium Dedicated Worker tests in `apps/editor/e2e/security.spec.ts` (`pnpm test:e2e:security` and CI `E2E Security` job).

| ID           | Boundary | Invariant                                                                                                                                                                                                                       | Enforced By                                                                                                            | Verified In                                           |
| ------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `SEC-URL-01` | B1       | `decodePayload` rejects shared URL payloads above 512 KB decompressed without allocating full buffers.                                                                                                                          | `@glyphide/url-migration/codec`                                                                                        | Tier 1                                                |
| `SEC-URL-02` | B1       | Opening a shared URL with code blocks engine init and execution until the user grants trust.                                                                                                                                    | `apps/editor` (`WorkspaceSession`, `EngineModel`)                                                                      | Tier 1, Tier 3                                        |
| `SEC-RPC-01` | B2       | Host bus guards reject malformed JSON-RPC envelopes and prototype-chain keys.                                                                                                                                                   | `@glyphide/rpc-protocol/guards`, `@glyphide/orchestrator`                                                              | Tier 1, Tier 2                                        |
| `SEC-NET-01` | B3, B4   | QuickJS `fetch` and MicroPython HTTP allow only `http:` and `https:` URLs without embedded credentials.                                                                                                                         | `@glyphide/network-policy`                                                                                             | Tier 1, Tier 2, Tier 3                                |
| `SEC-NET-02` | B3, B4   | Network policy blocks loopback, RFC1918, metadata, CGNAT, multicast, ULA, and IPv4-mapped IPv6 hosts on initial and final URLs.                                                                                                 | `@glyphide/network-policy`                                                                                             | Tier 1, Tier 2, Tier 3                                |
| `SEC-NET-03` | B3, B4   | Both engines strip `Cookie`, `Authorization`, and `Proxy-Authorization`, omit credentials, and drop `Set-Cookie` from responses.                                                                                                | `@glyphide/network-policy`, engine adapters                                                                            | Tier 1, Tier 2, Tier 3                                |
| `SEC-NET-04` | B3, B4   | Both engines reject response bodies above `maxFetchResponseBytes` (4 MB default) before copying into WASM memory.                                                                                                               | `@glyphide/network-policy`, engine adapters                                                                            | Tier 1, Tier 2, Tier 3                                |
| `SEC-NET-05` | B3, B4   | Engine adapters accept `allowPrivateNetwork` only through constructors and ignore it in `ENGINE.INIT` RPC params.                                                                                                               | `QuickJSEngineAdapter`, `MicropythonEngineAdapter`                                                                     | Tier 1, Tier 2                                        |
| `SEC-MP-01`  | B4       | MicroPython `import js` returns an empty frozen object with zero host APIs (`caches`, `indexedDB`, `Worker`, `fetch`, `postMessage`, `Function`, `eval`).                                                                       | `MicropythonEngineAdapter`, `http-client.ts`                                                                           | Tier 1, Tier 2, Tier 3                                |
| `SEC-MP-02`  | B4       | MicroPython `ENGINE.INIT` validates `timeout`, `memoryLimit`, `maxOutputMemory`, and `maxFetchResponseBytes` before updating active config.                                                                                     | `MicropythonEngineAdapter`                                                                                             | Tier 1, Tier 2                                        |
| `SEC-MP-03`  | B2, B4   | Browser `Worker.terminate()` stops MicroPython infinite loops and memory bombs cleanly, and the engine recovers for follow-up runs.                                                                                             | `EngineOrchestrator`, browser Web Worker                                                                               | Tier 2 (list bomb), Tier 3 (infinite loop, dict bomb) |
| `SEC-QJS-01` | B3       | QuickJS guest globals expose no host APIs (`indexedDB`, `Worker`, `localStorage`, `caches`, `process`) and reject dynamic `import()`.                                                                                           | `QuickJSEngineAdapter`                                                                                                 | Tier 2, Tier 3                                        |
| `SEC-QJS-02` | B3       | Guest prototype mutations (`Object`, `Array`, `Promise`, `Function`) cannot corrupt host bridges (`console`, timers, `fetch`, `URL`, `structuredClone`).                                                                        | QuickJS preludes (`console-ast-builder.ts`, `web-apis-prelude.ts`, `fetch-apis-prelude.ts`, `utility-apis-prelude.ts`) | Tier 1, Tier 2                                        |
| `SEC-QJS-03` | B3       | QuickJS `ENGINE.INIT` validates all numeric limits, enforces accurate memory and `maxStackSize` probe bounds (`64 KiB` OOM headroom), and recovers cleanly after throws, policy rejections, OOM aborts, and escaped WASM traps. | `QuickJSEngineAdapter`, `EngineOrchestrator`                                                                           | Tier 1, Tier 2                                        |
| `SEC-UI-01`  | B5       | Production builds inject a strict `<meta>` CSP (`script-src 'self' 'wasm-unsafe-eval'`, `object-src 'none'`, `base-uri 'self'`) with zero violations.                                                                           | `apps/editor/vite.config.ts`                                                                                           | Tier 3                                                |

---

## 4. Known Platform Constraints and Non-Goals

- **DNS rebinding and hostname resolution:** Browser JavaScript cannot inspect DNS records before `fetch` or `XMLHttpRequest` connects. `@glyphide/network-policy` blocks literal private IPs and reserved suffixes (`.localhost`, `.local`, `.internal`). Browser CORS (`mode: "cors"`, `credentials: "omit"`) and Private Network Access guard public hostnames that resolve to private IPs.
- **GitHub Pages HTTP headers:** GitHub Pages does not support custom HTTP response headers. A `<meta>` CSP cannot enforce `frame-ancestors` and does not propagate to same-origin module Web Workers. If Glyphide moves behind a CDN later, serve CSP as an HTTP header and add `frame-ancestors 'none'`.
- **CodeMirror 6 runtime styles:** CodeMirror 6 (`style-mod`) injects `<style>` elements dynamically at runtime. Production CSP uses `style-src 'self' 'unsafe-inline'` while keeping `script-src` free of `'unsafe-inline'` and `'unsafe-eval'`.
- **Cross-origin public API calls:** Glyphide allows playground `fetch` and `requests` calls to public CORS-enabled APIs by design.

---

## 5. Running Security Verification

- **Full unit, integration, and Node security suite (also runs in `lefthook` and CI):**

  ```bash
  pnpm test
  ```
- **Security project filter only (stdout output, fail-closed):**

  ```bash
  pnpm test:security
  ```
- **Real-browser Worker security suite (Playwright Chromium, also runs in CI `E2E Security` job):**

  ```bash
  pnpm test:e2e:security
  ```
