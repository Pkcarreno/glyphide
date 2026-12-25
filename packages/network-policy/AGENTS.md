# @glyphide/network-policy

Shared outbound HTTP network policy for Glyphide execution engines (ADR 0002 and ADR 0004).

## Principles and Invariants

- **Zero Runtime Dependencies**: Keep `dependencies` empty so every engine worker stays small and deterministic.
- **Direct Module Exports**: Export `./constants` and `./policy` directly without a barrel file (`index.ts`).
- **Engine Agnostic**: Keep policy checks independent of QuickJS, MicroPython, and JSON-RPC internals.
- **Fail-Closed Defaults**: Always enforce `http:` and `https:` schemes and reject embedded credentials, even when `allowPrivateNetwork` is `true`.
- **Shared Byte-Limit Semantics**: Keep `assertContentLengthAllowed`, `assertByteLengthAllowed`, and `readBoundedResponseBody` aligned on `FetchPolicyError` so streaming `fetch` and synchronous `XMLHttpRequest` return identical policy errors.
