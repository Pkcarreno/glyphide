# @glyphide/micropython-engine

Execution engine utilizing MicroPython compiled to WebAssembly for sandboxed Python evaluation.

## Architecture

- **Adapter / Worker Separation**:
  - `./worker-factory`: Host-side factory creating the Web Worker without pulling MicroPython WASM runtime loaders into the main-thread bundle.
  - `./adapter`: Worker-side engine adapter managing MicroPython runtime lifecycle, execution options, and WASM initialization.
  - `./worker`: Web Worker entry point running the MicroPython WASM runtime.
- **I/O Streaming**:
  - Captures Python standard streams (`stdout`, `stderr`) and converts them into typed engine output events.
- **Sandboxing & Lifecycle**:
  - Isolates `import js` and `import jsffi` at the bridge root and module table. Replaces `proxy_js_ref[0]` with an empty frozen object and blocks new proxy allocations.
  - Routes `urequests`, `requests`, and `urllib.request` through a private HTTP Host Bridge in JavaScript.
  - Enforces `@glyphide/network-policy` for URLs, redirects, headers, credentials, timeouts, and response size caps.
  - Accepts `allowPrivateNetwork` only in the `MicropythonEngineAdapter` constructor and ignores it in `ENGINE.INIT` RPC parameters.
  - Validates `timeout`, `memoryLimit`, `maxOutputMemory`, and `maxFetchResponseBytes` on `ENGINE.INIT` before updating active configuration, then echoes confirmed limits.
  - Adheres strictly to the JSON-RPC 2.0 messages defined in `@glyphide/rpc-protocol`.
