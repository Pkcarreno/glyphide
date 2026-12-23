---
status: accepted
---

# QuickJS Fetch Network Policy

The QuickJS `fetch` Host Bridge enforces a strict network policy by default: only `http:` and `https:` public destinations are permitted, sensitive headers are stripped, credentials are omitted, and response bodies are capped at 4 MB.

## Context

`QuickJSEngineAdapter` previously forwarded `fetch` calls directly to `globalThis.fetch` with no URL filtering, header sanitization, or response-size limit. Six network security probes (`R-SEC-QJS-05` through `R-SEC-QJS-10`) remained skipped because `dispose()` aborted WASM while a `fetch` promise was in flight. At the same time, functional integration tests exercise `fetch` against a local `127.0.0.1` mock server.

## Decision

The `fetch` Host Bridge enforces these controls by default:

1. Accept only `http:` and `https:` URLs without embedded credentials.
2. Reject loopback (`localhost`, `127.0.0.0/8`, `::1`), RFC1918 private ranges, link-local and cloud metadata addresses (`169.254.0.0/16`, `fe80::/10`), CGNAT (`100.64.0.0/10`), IPv6 unique local (`fc00::/7`), and IPv4-mapped IPv6 forms on both the request URL and the final `Response.url`.
3. Force `credentials: "omit"` and `mode: "cors"`, strip `cookie`, `authorization`, and `proxy-authorization` from request headers, and omit `set-cookie` from exposed response headers.
4. Stream response bodies and abort when total bytes exceed the configured cap (default 4 MB).
5. Reject policy, network, and JSON parse failures with standard QuickJS `Error` / `TypeError` / `SyntaxError` instances rather than plain strings.

Local integration tests pass a constructor-only option (`allowPrivateNetwork: true`) on `QuickJSEngineAdapter`. That option is never accepted through `ENGINE.INIT` JSON-RPC parameters.

## Considered Options

- **Unrestricted `fetch` relying only on browser CORS**: Rejected because it fails security audit invariants (`R-SEC-QJS-05`..`10`), permits blind requests to private or metadata endpoints, and allows unbounded response-body memory exhaustion.
- **Manual redirect handling (`redirect: "manual"`)**: Rejected because browsers return opaque redirect responses across CORS without a readable `Location` header, which breaks legitimate public APIs that redirect. Validating both the initial URL and final `Response.url` under `mode: "cors"` and `credentials: "omit"` preserves public API redirects while blocking private-network reads.

## Consequences

- All six probes in `network-security.security.spec.ts` run un-skipped in CI.
- Functional `fetch` tests against `127.0.0.1` require the constructor-only `allowPrivateNetwork` opt-in in the test worker factory.
- Public APIs that return responses larger than 4 MB fail with a policy `TypeError` unless the host configures a higher cap.
