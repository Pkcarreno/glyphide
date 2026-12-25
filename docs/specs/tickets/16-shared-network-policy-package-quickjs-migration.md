# 16: Shared `@glyphide/network-policy` Package and QuickJS Migration

**What to build:**
Extract a zero-dependency workspace package `@glyphide/network-policy` as the single source of truth for outbound HTTP policy across engines (ADR 0002 and ADR 0004). Move URL and redirect validation, header sanitization, byte-limit constants, stream cancellation, and bounded body reading into direct module exports (no barrel file). Add `assertByteLengthAllowed` for synchronous XHR parity, wire the build into Turborepo and root lint tasks, and migrate `@glyphide/quickjs-engine` with zero regressions.

**Blocked by:**

- None (can start immediately)

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/400

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/398

**Status:** ready-for-agent

- [ ] `@glyphide/network-policy` exists as a private ESM workspace package with zero runtime dependencies, unbundled `tsdown` output with TypeScript declarations, direct module exports (no barrel file), and a package-local `AGENTS.md`.
- [ ] `@glyphide/network-policy` exports `FetchPolicyError`, `HeaderPair`, `FetchPolicyOptions`, response byte-limit constants (`DEFAULT_MAX_FETCH_RESPONSE_BYTES`, `MIN_MAX_FETCH_RESPONSE_BYTES`, `MAX_MAX_FETCH_RESPONSE_BYTES`), `assertFetchUrlAllowed`, `assertFetchResponseUrlAllowed`, `sanitizeRequestHeaders`, `sanitizeResponseHeaders`, `assertContentLengthAllowed`, `assertByteLengthAllowed`, `cancelStreamSafely`, and `readBoundedResponseBody`.
- [ ] Colocated unit tests in `@glyphide/network-policy` cover protocols, embedded credentials, loopback, RFC1918, link-local and cloud metadata, CGNAT, multicast, unspecified, ULA, IPv4-mapped IPv6 forms, redirect URL validation, header stripping, streaming byte limits, and `assertByteLengthAllowed`.
- [ ] `@glyphide/quickjs-engine` consumes `@glyphide/network-policy` while preserving its existing public type and constant exports and passing all existing QuickJS unit, integration, and security tests unchanged.
- [ ] Root lint tasks in Turborepo depend on building `@glyphide/network-policy`, matching the other workspace library packages.
- [ ] `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm knip`, and `pnpm test` pass with zero regressions.
