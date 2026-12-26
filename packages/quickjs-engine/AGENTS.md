# @glyphide/quickjs-engine

Execution engine using QuickJS-NG compiled to WebAssembly (`quickjs-wasi` pinned to `3.11.0`, core `quickjs.wasm` only) for sandboxed JavaScript evaluation.

## Architecture

- **Adapter / Worker Separation**:
  - `./worker-factory`: Host-side factory creating the Web Worker without pulling QuickJS WASM runtime loaders into the main-thread bundle.
  - `./adapter`: Worker-side engine adapter managing `quickjs-wasi` VM lifecycle, execution options, native `onUnhandledRejection` tracking, and background WASM preloading via `wasm-loader.ts`.
  - `./worker`: Web Worker entry point installing the `Symbol.dispose` compatibility guard, preloading `quickjs.wasm`, and executing inside an isolated thread.
- **Native Core Intrinsics**:
  - Uses `Intrinsics.ALL` for native QuickJS-NG `DOMException`, `atob`/`btoa` (with a minimal `arguments.length < 1` WebIDL guard), and `performance.now()`/`performance.timeOrigin` (backed by a monotonic `wasi.clock_time_get` override).
  - Omits dynamically linked `.so` extensions (`url.so`, `crypto.so`, `headers.so`, `encoding.so`, `structured-clone.so`).
- **Structured Console AST**:
  - Intercepts engine `console.*` calls and parses arguments into structured `ConsoleToken[]` AST tokens instead of serializing to flat strings.
- **Sandboxing, Primordial Hygiene, and Lifecycle**:
  - Each run executes inside QuickJS-NG WASI linear memory with timeout, accurate `malloc_usable_size` memory limits (`64 KiB` OOM headroom), `256 KiB` `maxStackSize` stack probes, and timer limits, plus `@glyphide/network-policy` checks on `fetch`.
  - Standard guest JavaScript features (`eval`, `new Function`, and guest prototype mutations) stay enabled inside WebAssembly linear memory (ADR 0004).
  - Guest preludes (`console-ast-builder.ts`, `web-apis-prelude.ts`, `fetch-apis-prelude.ts`, `utility-apis-prelude.ts`) capture built-in primordials before guest code executes.
  - Internal maps, property descriptors, and Host Bridge payloads use null-prototype objects created via the captured `Object.create` prelude hook (`createNullObject`) and `vm.defineProp` so guest prototype mutations cannot corrupt Host Bridges.
  - Adheres strictly to the JSON-RPC 2.0 messages defined in `@glyphide/rpc-protocol`.
