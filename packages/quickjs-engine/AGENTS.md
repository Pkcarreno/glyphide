# @glyphide/quickjs-engine

Execution engine using QuickJS compiled to WebAssembly (`quickjs-emscripten-core` with the `@jitl/quickjs-wasmfile-release-sync` runtime variant) for sandboxed JavaScript evaluation.

## Architecture

- **Adapter / Worker Separation**:
  - `./worker-factory`: Host-side factory creating the Web Worker without pulling QuickJS WASM runtime loaders into the main-thread bundle.
  - `./adapter`: Worker-side engine adapter managing QuickJS runtime lifecycle, execution options, and background WASM preloading.
  - `./worker`: Web Worker entry point preloading QuickJS WASM and executing inside an isolated thread.
- **Structured Console AST**:
  - Intercepts engine `console.*` calls and parses arguments into structured `ConsoleToken[]` AST tokens instead of serializing to flat strings.
- **Sandboxing, Primordial Hygiene, and Lifecycle**:
  - Each run executes inside QuickJS WebAssembly linear memory with timeout, memory, and timer limits, plus `@glyphide/network-policy` checks on `fetch`.
  - Standard guest JavaScript features (`eval`, `new Function`, and guest prototype mutations) stay enabled inside WebAssembly linear memory (ADR 0004).
  - Guest preludes (`console-ast-builder.ts`, `web-apis-prelude.ts`, `fetch-apis-prelude.ts`, `utility-apis-prelude.ts`) capture built-in primordials before guest code executes.
  - Internal maps, property descriptors, and Host Bridge payloads use null-prototype objects so guest prototype mutations cannot corrupt Host Bridges.
  - Adheres strictly to the JSON-RPC 2.0 messages defined in `@glyphide/rpc-protocol`.
