import type { Arbitrary } from "fast-check";
import {
  anything,
  array,
  assert,
  constantFrom,
  oneof,
  property,
  string,
  tuple,
} from "fast-check";
import { describe, expect, it } from "vitest";
import {
  isEngineCapabilities,
  isEngineOutputBatchPayload,
  isEngineOutputPayload,
  isHostToEngineRequest,
  isJsonRpcFail,
  isJsonRpcMessage,
  isJsonRpcNotification,
  isJsonRpcOk,
  isJsonRpcRequest,
  isJsonRpcResponse,
} from "./guards.ts";

const ADVERSARIAL_VALUES = [
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
  -0,
  null,
  undefined,
  "",
  "2.0",
  [],
  Object.create(null),
];

const PROTOTYPE_KEYS = [
  "__proto__",
  "constructor",
  "toString",
  "valueOf",
  "hasOwnProperty",
];

function createAdversarialRecordArbitrary(): Arbitrary<
  Record<string, unknown>
> {
  const keyArb = constantFrom(
    "jsonrpc",
    "id",
    "method",
    "params",
    "result",
    "error",
    "code",
    "message",
    "data",
    "type",
    "isInterruptible",
    "isStateful",
    "supportedLanguages",
    ...PROTOTYPE_KEYS
  );
  const valArb = oneof(
    anything(),
    constantFrom(...ADVERSARIAL_VALUES),
    constantFrom("2.0", "ENGINE.INIT", "ENGINE.RUN", "ENGINE.RESET")
  );
  return array(tuple(keyArb, valArb), { maxLength: 8, minLength: 0 }).map(
    (entries) => {
      const record: Record<string, unknown> = {};
      for (const [key, value] of entries) {
        Object.defineProperty(record, key, {
          configurable: true,
          enumerable: true,
          value,
          writable: true,
        });
      }
      return record;
    }
  );
}

describe("JSON-RPC guards property fuzzing", () => {
  it("returns booleans without throwing for arbitrary unknown values", async () => {
    await assert(
      property(anything(), (value) => {
        const results = [
          isJsonRpcMessage(value),
          isJsonRpcRequest(value),
          isJsonRpcNotification(value),
          isJsonRpcOk(value),
          isJsonRpcFail(value),
          isJsonRpcResponse(value),
          isHostToEngineRequest(value),
          isEngineOutputBatchPayload(value),
          isEngineOutputPayload(value),
          isEngineCapabilities(value),
        ];

        for (const result of results) {
          expect(typeof result).toBe("boolean");
        }
      }),
      { numRuns: 300 }
    );
  });

  it("enforces mutual exclusivity invariants under adversarial object payloads", async () => {
    await assert(
      property(createAdversarialRecordArbitrary(), (payload) => {
        const isOk = isJsonRpcOk(payload);
        const isFail = isJsonRpcFail(payload);
        const isRequest = isJsonRpcRequest(payload);
        const isNotification = isJsonRpcNotification(payload);
        const isResponse = isJsonRpcResponse(payload);

        expect(isOk && isFail).toBe(false);
        expect(isRequest && isNotification).toBe(false);
        expect(isResponse).toBe(isOk || isFail);
        expect(isHostToEngineRequest(payload) && !isRequest).toBe(false);
      }),
      { numRuns: 300 }
    );
  });

  it("rejects prototype-inherited jsonrpc or payload properties", async () => {
    await assert(
      property(constantFrom("2.0", "1.0"), string(), (version, method) => {
        const proto = { id: 1, jsonrpc: version, method, type: "log" };
        const derived = Object.create(proto) as Record<string, unknown>;

        expect(isJsonRpcMessage(derived)).toBe(false);
        expect(isJsonRpcRequest(derived)).toBe(false);
        expect(isJsonRpcNotification(derived)).toBe(false);
        expect(isEngineOutputPayload(derived)).toBe(false);
      }),
      { numRuns: 50 }
    );
  });
});
