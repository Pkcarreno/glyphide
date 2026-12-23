# 05: Binary Output Batch Protocol Codec and Transferable Orchestrator

**What to build:**
Add the zero-dependency `ENGINE.OUTPUT_BATCH` binary batch contract and codec to `@glyphide/rpc-protocol`. Wire transferable `ArrayBuffer` dispatch and notification fast-path validation into `@glyphide/orchestrator`. Keep `ENGINE.OUTPUT` and `maxOutputRate` intact temporarily so existing engines and conformance suites stay green.

**Blocked by:** None (can start immediately).

**Tracker Issue:** https://github.com/Pkcarreno/glyphide/issues/338

**Parent Spec:** https://github.com/Pkcarreno/glyphide/issues/337

**Status:** completed (https://github.com/Pkcarreno/glyphide/pull/342)

- [x] Export `EngineMethod.OutputBatch` (`"ENGINE.OUTPUT_BATCH"`), `EngineOutputBatchPayload`, `isEngineOutputBatchPayload`, and `maxOutputMemory?: number` in `EngineInitParams` (coexisting temporarily with `maxOutputRate`).
- [x] Implement a deterministic little-endian binary batch codec (`OutputBatchWriter` and `decodeOutputBatch`) supporting `plainUtf8Text`, `binaryPrimitiveTokens` (`null`, `undefined`, `boolean`, `int32`, `float64`, `string`, `bigint`), and `rawQuickJsJsonTokens` with zero external dependencies.
- [x] Keep `EngineMethod.Output` and `EngineOutputPayload` unchanged for backwards compatibility with `MockEngineAdapter`, system notices, and JSON-RPC 2.0 conformance tests.
- [x] Extend `RpcTransport.postMessage` with an optional `transfer?: Transferable[]` argument. Forward transfer lists in `WorkerTransport` and pass `ArrayBuffer` payloads directly in `DirectTransport`.
- [x] Check notification shape (`!("id" in data)`) before `Ok`, `Fail`, and `Request` guards in `MessageBus.#handleMessage` while keeping identical malformed-envelope rejection.
- [x] Add optional `onOutputBatch` to `OrchestratorEvents`. Route valid `ENGINE.OUTPUT_BATCH` payloads to `onOutputBatch`, or decode automatically into `onOutput` when omitted.
- [x] Add unit and adversarial tests for codec edge cases (`NaN`, `Infinity`, `-0`, negative integers, Unicode, empty strings, `BigInt`, malformed `ArrayBuffer`), transfer forwarding, bus dispatch, and `onOutput` fallback.
- [x] `pnpm typecheck`, `pnpm test`, and `pnpm lint` pass with zero regressions.
