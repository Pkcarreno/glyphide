# @glyphide/quickjs-engine

Execution engine utilizing QuickJS compiled to WebAssembly (`quickjs-emscripten-core` with the `@jitl/quickjs-wasmfile-release-sync` runtime variant) for sandboxed JavaScript evaluation.

## Architecture

- **Adapter / Worker Separation**:
  - `./worker-factory`: Host-side factory creating the Web Worker without pulling QuickJS WASM runtime loaders into the main-thread bundle.
  - `./adapter`: Worker-side engine adapter managing QuickJS runtime lifecycle, execution options, and background WASM preloading.
  - `./worker`: Web Worker entry point preloading QuickJS WASM and executing inside an isolated thread.
- **Structured Console AST**:
  - Intercepts engine `console.*` calls and parses arguments into structured `ConsoleToken[]` AST tokens instead of serializing to flat strings.
- **Sandboxing & Lifecycle**:
  - Each run executes inside a fresh or isolated QuickJS context with execution limits.
  - Adheres strictly to the JSON-RPC 2.0 messages defined in `@glyphide/rpc-protocol`.
