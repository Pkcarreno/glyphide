import type { Arbitrary } from "fast-check";
import {
  array,
  assert,
  bigInt,
  boolean,
  constant,
  constantFrom,
  double,
  integer,
  oneof,
  property,
  string,
  uint8Array,
} from "fast-check";
import { describe, expect, it } from "vitest";
import type {
  OutputBatchRecordInput,
  OutputPrimitiveValue,
} from "./output-batch.ts";
import {
  decodeOutputBatch,
  decodeOutputPayload,
  encodeOutputBatch,
  isValidOutputBatchHeader,
  OUTPUT_BATCH_HEADER_BYTE_LENGTH,
  OUTPUT_BATCH_MAGIC_BYTE_0,
  OUTPUT_BATCH_MAGIC_BYTE_1,
  OUTPUT_BATCH_RECORD_HEADER_BYTE_LENGTH,
  OUTPUT_BATCH_VERSION,
  OutputBatchWriter,
  OutputEncoding,
  OutputTypeCode,
  PrimitiveTokenTag,
  readOutputBatchHeader,
  readOutputBatchRecords,
  resolveOutputTypeCode,
  resolveOutputTypeName,
} from "./output-batch.ts";
import type { EngineOutputBatchPayload } from "./types.ts";

const KNOWN_TYPE_CASES: readonly [string, OutputTypeCode][] = [
  ["log", OutputTypeCode.Log],
  ["warn", OutputTypeCode.Warn],
  ["error", OutputTypeCode.Error],
  ["info", OutputTypeCode.Info],
  ["debug", OutputTypeCode.Debug],
  ["table", OutputTypeCode.Table],
  ["group", OutputTypeCode.Group],
  ["groupCollapsed", OutputTypeCode.GroupCollapsed],
  ["groupEnd", OutputTypeCode.GroupEnd],
  ["timeLog", OutputTypeCode.TimeLog],
  ["timeEnd", OutputTypeCode.TimeEnd],
  ["count", OutputTypeCode.Count],
  ["assert", OutputTypeCode.Assert],
  ["trace", OutputTypeCode.Trace],
  ["stdout", OutputTypeCode.Stdout],
  ["stderr", OutputTypeCode.Stderr],
  ["system", OutputTypeCode.System],
];

function createBatchFromBytes(
  bytes: number[],
  count: number,
  byteLength = bytes.length
): EngineOutputBatchPayload {
  const { buffer } = new Uint8Array(bytes);
  return { buffer, byteLength, count };
}

function patchBatchBytes(
  payload: EngineOutputBatchPayload,
  mutator: (view: DataView, bytes: Uint8Array) => void
): EngineOutputBatchPayload {
  const copy = new Uint8Array(payload.buffer).slice();
  mutator(new DataView(copy.buffer), copy);
  return {
    buffer: copy.buffer,
    byteLength: payload.byteLength,
    count: payload.count,
  };
}

describe("output-batch wire format", () => {
  it("encodes exact little-endian header and record bytes matching the spec", () => {
    const baseTimestampMs = 1_700_000_000_000;
    const payload = encodeOutputBatch(
      [
        {
          encoding: OutputEncoding.PlainUtf8Text,
          text: "hi",
          timestampMs: baseTimestampMs + 5,
          type: "stdout",
        },
        {
          encoding: OutputEncoding.BinaryPrimitiveTokens,
          timestampMs: baseTimestampMs + 10,
          type: "log",
          values: [null, 42, -0],
        },
      ],
      baseTimestampMs
    );

    const bytes = new Uint8Array(payload.buffer, 0, payload.byteLength);
    const view = new DataView(payload.buffer, 0, payload.byteLength);

    expect(OUTPUT_BATCH_MAGIC_BYTE_0).toBe(0x47);
    expect(OUTPUT_BATCH_MAGIC_BYTE_1).toBe(0x4c);
    expect(OUTPUT_BATCH_VERSION).toBe(1);
    expect(OUTPUT_BATCH_HEADER_BYTE_LENGTH).toBe(16);
    expect(OUTPUT_BATCH_RECORD_HEADER_BYTE_LENGTH).toBe(10);

    // 16-byte batch header
    expect(bytes[0]).toBe(0x47);
    expect(bytes[1]).toBe(0x4c);
    expect(bytes[2]).toBe(1);
    expect(bytes[3]).toBe(0);
    expect(view.getUint32(4, true)).toBe(2);
    expect(view.getFloat64(8, true)).toBe(baseTimestampMs);

    // Record 0: stdout (14), PlainUtf8Text (0), delta 5, payload "hi" (2 bytes)
    expect(bytes[16]).toBe(14);
    expect(bytes[17]).toBe(0);
    expect(view.getUint32(18, true)).toBe(5);
    expect(view.getUint32(22, true)).toBe(2);
    expect(bytes[26]).toBe(0x68);
    expect(bytes[27]).toBe(0x69);

    // Record 1: log (0), BinaryPrimitiveTokens (1), delta 10, payload 17 bytes
    // tokenCount(2) + NULL(1) + INT32(1+4) + FLOAT64(1+8) = 17
    expect(bytes[28]).toBe(0);
    expect(bytes[29]).toBe(1);
    expect(view.getUint32(30, true)).toBe(10);
    expect(view.getUint32(34, true)).toBe(17);
    expect(view.getUint16(38, true)).toBe(3);
    expect(bytes[40]).toBe(PrimitiveTokenTag.Null);
    expect(bytes[41]).toBe(PrimitiveTokenTag.Int32);
    expect(view.getInt32(42, true)).toBe(42);
    expect(bytes[46]).toBe(PrimitiveTokenTag.Float64);
    expect(Object.is(view.getFloat64(47, true), -0)).toBe(true);
    expect(payload.byteLength).toBe(55);
  });

  it("maps all 17 known output types and custom fallback codes", () => {
    for (const [typeName, expectedCode] of KNOWN_TYPE_CASES) {
      expect(resolveOutputTypeCode(typeName)).toBe(expectedCode);
      expect(resolveOutputTypeName(expectedCode)).toBe(typeName);
    }

    expect(resolveOutputTypeCode("print")).toBe(OutputTypeCode.Custom);
    expect(resolveOutputTypeCode("")).toBe(OutputTypeCode.Custom);
    expect(resolveOutputTypeName(OutputTypeCode.Custom)).toBeUndefined();
    expect(resolveOutputTypeName(17)).toBeUndefined();
    expect(resolveOutputTypeName(254)).toBeUndefined();
  });

  it("round-trips an empty batch created by encodeOutputBatch([])", () => {
    const payload = encodeOutputBatch([], 1234);
    expect(payload.byteLength).toBe(16);
    expect(payload.count).toBe(0);
    expect(isValidOutputBatchHeader(payload.buffer, 16, 0)).toBe(true);
    expect(readOutputBatchHeader(payload)).toEqual({
      baseTimestampMs: 1234,
      flags: 0,
      recordCount: 0,
      version: 1,
    });
    expect(decodeOutputBatch(payload)).toEqual([]);
  });
});

describe("output-batch record round-trips", () => {
  it("round-trips plainUtf8Text including empty, Unicode, NUL, and strings over 16 KB", () => {
    const longText = `prefix-${"é🚀".repeat(6000)}-suffix`;
    expect(longText.length).toBeGreaterThan(16_384);

    const texts = ["", "hello world", "漢字\u0000🚀café", longText];
    const payload = encodeOutputBatch(
      texts.map((text, index) => ({
        encoding: OutputEncoding.PlainUtf8Text,
        text,
        timestampMs: 1000 + index,
        type: "stdout",
      })),
      1000
    );

    const decoded = decodeOutputBatch(payload);
    expect(decoded.map((record) => record.data)).toEqual(texts);
    expect(decoded.map((record) => record.timestampMs)).toEqual([
      1000, 1001, 1002, 1003,
    ]);
  });

  it("round-trips all binaryPrimitiveTokens tags including -0, NaN, Infinity, Int32 bounds, and BigInt", () => {
    const values: OutputPrimitiveValue[] = [
      null,
      undefined,
      false,
      true,
      0,
      -0,
      -2_147_483_648,
      2_147_483_647,
      -2_147_483_649,
      2_147_483_648,
      123.456,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      "",
      "emoji 🚀 漢字",
      0n,
      -123_456_789_012_345_678_901_234_567_890n,
      999_999_999_999_999_999_999_999_999_999n,
    ];

    const payload = encodeOutputBatch(
      [
        {
          encoding: OutputEncoding.BinaryPrimitiveTokens,
          timestampMs: 500,
          type: "log",
          values,
        },
        {
          encoding: OutputEncoding.BinaryPrimitiveTokens,
          timestampMs: 501,
          type: "debug",
          values: [],
        },
      ],
      500
    );

    const decoded = decodeOutputBatch(payload);
    const tokens = decoded[0].data as { type: string; value?: unknown }[];

    expect(tokens).toHaveLength(values.length);
    expect(tokens[0]).toEqual({ type: "null" });
    expect(tokens[1]).toEqual({ type: "undefined" });
    expect(tokens[2]).toEqual({ type: "boolean", value: false });
    expect(tokens[3]).toEqual({ type: "boolean", value: true });
    expect(tokens[4]).toEqual({ type: "number", value: 0 });
    expect(Object.is(tokens[4].value, 0)).toBe(true);
    expect(Object.is(tokens[5].value, -0)).toBe(true);
    expect(tokens[6]).toEqual({ type: "number", value: -2_147_483_648 });
    expect(tokens[7]).toEqual({ type: "number", value: 2_147_483_647 });
    expect(tokens[8]).toEqual({ type: "number", value: -2_147_483_649 });
    expect(tokens[9]).toEqual({ type: "number", value: 2_147_483_648 });
    expect(tokens[10]).toEqual({ type: "number", value: 123.456 });
    expect(Number.isNaN(tokens[11].value)).toBe(true);
    expect(tokens[12]).toEqual({
      type: "number",
      value: Number.POSITIVE_INFINITY,
    });
    expect(tokens[13]).toEqual({
      type: "number",
      value: Number.NEGATIVE_INFINITY,
    });
    expect(tokens[14]).toEqual({ type: "string", value: "" });
    expect(tokens[15]).toEqual({ type: "string", value: "emoji 🚀 漢字" });
    expect(tokens[16]).toEqual({ type: "bigint", value: "0" });
    expect(tokens[17]).toEqual({
      type: "bigint",
      value: "-123456789012345678901234567890",
    });
    expect(tokens[18]).toEqual({
      type: "bigint",
      value: "999999999999999999999999999999",
    });

    expect(decoded[1].data).toEqual([]);
  });

  it("round-trips rawQuickJsJsonTokens and custom type names", () => {
    const complexTokens = [
      {
        properties: {
          nested: { elements: [{ type: "number", value: 7 }], type: "array" },
        },
        type: "object",
      },
    ];
    const payload = encodeOutputBatch(
      [
        {
          encoding: OutputEncoding.RawQuickJsJsonTokens,
          json: JSON.stringify(complexTokens),
          timestampMs: 2000,
          type: "custom-🚀",
        },
        {
          encoding: OutputEncoding.RawQuickJsJsonTokens,
          json: "[]",
          timestampMs: 2001,
          type: "",
        },
      ],
      2000
    );

    const decoded = decodeOutputBatch(payload);
    expect(decoded[0]).toEqual({
      data: complexTokens,
      encoding: OutputEncoding.RawQuickJsJsonTokens,
      timestampMs: 2000,
      type: "custom-🚀",
      typeCode: OutputTypeCode.Custom,
    });
    expect(decoded[1]).toEqual({
      data: [],
      encoding: OutputEncoding.RawQuickJsJsonTokens,
      timestampMs: 2001,
      type: "",
      typeCode: OutputTypeCode.Custom,
    });
  });

  it("clamps backwards timestamp deltas to zero", () => {
    const payload = encodeOutputBatch(
      [
        {
          encoding: OutputEncoding.PlainUtf8Text,
          text: "first",
          timestampMs: 1000,
          type: "log",
        },
        {
          encoding: OutputEncoding.PlainUtf8Text,
          text: "second",
          timestampMs: 900,
          type: "log",
        },
      ],
      1000
    );

    const decoded = decodeOutputBatch(payload);
    expect(decoded.map((record) => record.timestampMs)).toEqual([1000, 1000]);
  });

  it("uses explicit baseTimestampMs when records omit timestampMs", () => {
    const payload = encodeOutputBatch(
      [
        {
          encoding: OutputEncoding.PlainUtf8Text,
          text: "a",
          type: "log",
        },
      ],
      1000
    );

    const decoded = decodeOutputBatch(payload);
    expect(decoded[0].timestampMs).toBe(1000);
  });

  it("returns false from isValidOutputBatchHeader for non-ArrayBuffer values", () => {
    expect(
      isValidOutputBatchHeader(
        new Uint8Array(16) as unknown as ArrayBuffer,
        16,
        0
      )
    ).toBe(false);
  });
});

describe("OutputBatchWriter", () => {
  it("returns null when flushing an empty writer and tracks counts/byteLength accurately", () => {
    const writer = new OutputBatchWriter({ initialCapacityBytes: 64 });
    expect(writer.isEmpty).toBe(true);
    expect(writer.count).toBe(0);
    expect(writer.byteLength).toBe(0);
    expect(writer.flush()).toBeNull();

    writer.appendPlainText("stdout", "alpha", 10);
    writer.appendPrimitiveTokens("log", [1, "two"], 12);
    writer.appendRawJsonTokens("table", "[]", 15);

    expect(writer.isEmpty).toBe(false);
    expect(writer.count).toBe(3);
    expect(writer.byteLength).toBeGreaterThan(OUTPUT_BATCH_HEADER_BYTE_LENGTH);

    const first = writer.flush();
    expect(first).not.toBeNull();
    expect(writer.isEmpty).toBe(true);
    expect(writer.count).toBe(0);
    expect(writer.byteLength).toBe(0);

    // Subsequent writes must not mutate previously flushed batch bytes.
    const snapshot = new Uint8Array(
      first?.buffer as ArrayBuffer,
      0,
      first?.byteLength
    ).slice();

    writer.appendPlainText("stderr", "beta", 20);
    const second = writer.flush();
    expect(second).not.toBeNull();

    expect(
      new Uint8Array(first?.buffer as ArrayBuffer, 0, first?.byteLength)
    ).toEqual(snapshot);
    expect(decodeOutputBatch(second as EngineOutputBatchPayload)[0].data).toBe(
      "beta"
    );
  });

  it("grows capacity transparently across large appends and supports reset()", () => {
    const writer = new OutputBatchWriter({ initialCapacityBytes: 32 });
    const huge = "x".repeat(20_000);
    writer.appendPlainText("stdout", huge, 1);

    const flushed = writer.flush() as EngineOutputBatchPayload;
    expect(decodeOutputBatch(flushed)[0].data).toBe(huge);

    writer.appendPlainText("log", "discarded", 2);
    writer.reset();
    expect(writer.isEmpty).toBe(true);
    expect(writer.flush()).toBeNull();
  });

  it("rolls back partial state when an append fails validation", () => {
    const writer = new OutputBatchWriter();
    writer.appendPlainText("log", "valid", 100);
    const expectedBytes = writer.byteLength;

    expect(() => {
      writer.appendPrimitiveTokens(
        "log",
        [{} as unknown as OutputPrimitiveValue],
        101
      );
    }).toThrow(TypeError);

    expect(() => {
      writer.appendPlainText("log", "bad-ts", Number.NaN);
    }).toThrow(RangeError);

    expect(writer.count).toBe(1);
    expect(writer.byteLength).toBe(expectedBytes);

    const flushed = writer.flush() as EngineOutputBatchPayload;
    expect(decodeOutputBatch(flushed).map((record) => record.data)).toEqual([
      "valid",
    ]);
  });

  it("handles oversized custom type names and token counts with rollback", () => {
    const writer = new OutputBatchWriter();
    expect(() => {
      writer.appendPlainText("a".repeat(65_536), "msg", 1);
    }).toThrow(RangeError);
    expect(writer.isEmpty).toBe(true);

    expect(() => {
      writer.appendPrimitiveTokens("log", new Array(65_536).fill(null), 1);
    }).toThrow(RangeError);
    expect(writer.isEmpty).toBe(true);
  });
});

describe("output-batch adversarial decoding", () => {
  it("rejects malformed headers", () => {
    const valid = encodeOutputBatch(
      [
        {
          encoding: OutputEncoding.PlainUtf8Text,
          text: "ok",
          timestampMs: 10,
          type: "log",
        },
      ],
      10
    );

    expect(() => readOutputBatchHeader({ ...valid, byteLength: 15 })).toThrow();
    expect(() =>
      readOutputBatchHeader({
        ...valid,
        byteLength: valid.buffer.byteLength + 1,
      })
    ).toThrow();
    expect(() =>
      readOutputBatchHeader(
        patchBatchBytes(valid, (_view, bytes) => {
          bytes[0] = 0x00;
        })
      )
    ).toThrow();
    expect(() =>
      readOutputBatchHeader(
        patchBatchBytes(valid, (_view, bytes) => {
          bytes[2] = 2;
        })
      )
    ).toThrow();
    expect(() =>
      readOutputBatchHeader(
        patchBatchBytes(valid, (_view, bytes) => {
          bytes[3] = 1;
        })
      )
    ).toThrow();
    expect(() =>
      readOutputBatchHeader(
        patchBatchBytes(valid, (view) => {
          view.setUint32(4, 2, true);
        })
      )
    ).toThrow();
    expect(() =>
      readOutputBatchHeader(
        patchBatchBytes(valid, (view) => {
          view.setFloat64(8, Number.NaN, true);
        })
      )
    ).toThrow();
  });

  it("rejects malformed records, custom types, encodings, and trailing bytes", () => {
    const valid = encodeOutputBatch(
      [
        {
          encoding: OutputEncoding.PlainUtf8Text,
          text: "ok",
          timestampMs: 10,
          type: "log",
        },
      ],
      10
    );

    // Invalid typeCode (20)
    expect(() =>
      readOutputBatchRecords(
        patchBatchBytes(valid, (_view, bytes) => {
          bytes[16] = 20;
        })
      )
    ).toThrow();

    // Invalid encoding (9)
    expect(() =>
      readOutputBatchRecords(
        patchBatchBytes(valid, (_view, bytes) => {
          bytes[17] = 9;
        })
      )
    ).toThrow();

    // Payload byteLength beyond batch byteLength
    expect(() =>
      readOutputBatchRecords(
        patchBatchBytes(valid, (view) => {
          view.setUint32(22, 99, true);
        })
      )
    ).toThrow();

    // Trailing unread byte
    const padded = new Uint8Array(valid.byteLength + 1);
    padded.set(new Uint8Array(valid.buffer, 0, valid.byteLength));
    expect(() =>
      readOutputBatchRecords({
        buffer: padded.buffer,
        byteLength: padded.byteLength,
        count: 1,
      })
    ).toThrow();

    // Invalid UTF-8 in custom type name
    const badCustomType = createBatchFromBytes(
      [
        0x47,
        0x4c,
        1,
        0,
        1,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        OutputTypeCode.Custom,
        OutputEncoding.PlainUtf8Text,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        2,
        0,
        0xff,
        0xfe,
      ],
      1
    );
    expect(() => readOutputBatchRecords(badCustomType)).toThrow();
  });

  it("rejects malformed primitive, UTF-8, BigInt, and JSON payloads", () => {
    // Non-zero byteOffset view test
    const backing = new Uint8Array([
      0xaa,
      0xbb,
      1,
      0,
      PrimitiveTokenTag.Int32,
      7,
      0,
      0,
      0,
    ]);
    const shiftedView = backing.subarray(2);
    expect(
      decodeOutputPayload(OutputEncoding.BinaryPrimitiveTokens, shiftedView)
    ).toEqual([{ type: "number", value: 7 }]);

    // Truncated token count
    expect(() =>
      decodeOutputPayload(
        OutputEncoding.BinaryPrimitiveTokens,
        new Uint8Array([1])
      )
    ).toThrow();

    // Unknown tag
    expect(() =>
      decodeOutputPayload(
        OutputEncoding.BinaryPrimitiveTokens,
        new Uint8Array([1, 0, 99])
      )
    ).toThrow();

    // Trailing unread byte inside primitive payload
    expect(() =>
      decodeOutputPayload(
        OutputEncoding.BinaryPrimitiveTokens,
        new Uint8Array([1, 0, PrimitiveTokenTag.Null, 0])
      )
    ).toThrow();

    // OOB string length
    expect(() =>
      decodeOutputPayload(
        OutputEncoding.BinaryPrimitiveTokens,
        new Uint8Array([1, 0, PrimitiveTokenTag.String, 10, 0, 0, 0, 65])
      )
    ).toThrow();

    // Invalid BigInt text
    expect(() =>
      decodeOutputPayload(
        OutputEncoding.BinaryPrimitiveTokens,
        new Uint8Array([
          1,
          0,
          PrimitiveTokenTag.BigInt,
          3,
          0,
          0,
          0,
          0x61,
          0x62,
          0x63,
        ])
      )
    ).toThrow();

    // Invalid UTF-8 plain text
    expect(() =>
      decodeOutputPayload(
        OutputEncoding.PlainUtf8Text,
        new Uint8Array([0xff, 0xfe])
      )
    ).toThrow();

    // Invalid JSON
    expect(() =>
      decodeOutputPayload(
        OutputEncoding.RawQuickJsJsonTokens,
        new TextEncoder().encode("{bad json")
      )
    ).toThrow();
  });
});

function toExpectedPrimitiveToken(value: OutputPrimitiveValue): {
  type: string;
  value?: unknown;
} {
  if (value === null) {
    return { type: "null" };
  }
  if (value === undefined) {
    return { type: "undefined" };
  }
  switch (typeof value) {
    case "boolean":
      return { type: "boolean", value };
    case "number":
      return { type: "number", value };
    case "bigint":
      return { type: "bigint", value: String(value) };
    case "string":
      return { type: "string", value };
    default:
      throw new TypeError("Unexpected primitive value.");
  }
}

function matchesDecodedRecord(
  input: OutputBatchRecordInput,
  output: ReturnType<typeof decodeOutputBatch>[number]
): boolean {
  if (output.type !== input.type || output.encoding !== input.encoding) {
    return false;
  }
  if (input.encoding === OutputEncoding.PlainUtf8Text) {
    return output.data === input.text;
  }
  if (input.encoding === OutputEncoding.RawQuickJsJsonTokens) {
    return (
      JSON.stringify(output.data) === JSON.stringify(JSON.parse(input.json))
    );
  }
  const tokens = output.data as { type: string; value?: unknown }[];
  if (!Array.isArray(tokens) || tokens.length !== input.values.length) {
    return false;
  }
  return input.values.every((value, index) => {
    const expected = toExpectedPrimitiveToken(value);
    const actual = tokens[index];
    if (expected.type !== actual.type) {
      return false;
    }
    if (expected.type === "number") {
      return Object.is(actual.value, expected.value);
    }
    return actual.value === expected.value;
  });
}

describe("output-batch property fuzzing", () => {
  it("round-trips arbitrary mixed records losslessly", async () => {
    const primitiveArb = oneof(
      constant(null),
      constant(undefined),
      boolean(),
      integer(),
      double(),
      string({ maxLength: 40 }),
      bigInt()
    );
    const typeArb = oneof(
      constantFrom(...KNOWN_TYPE_CASES.map(([name]) => name)),
      string({ maxLength: 16 })
    );
    const recordArb: Arbitrary<OutputBatchRecordInput> = oneof(
      typeArb.chain((type) =>
        string({ maxLength: 80 }).map((text) => ({
          encoding: OutputEncoding.PlainUtf8Text,
          text,
          type,
        }))
      ),
      typeArb.chain((type) =>
        array(primitiveArb, { maxLength: 12 }).map((values) => ({
          encoding: OutputEncoding.BinaryPrimitiveTokens,
          type,
          values,
        }))
      ),
      typeArb.chain((type) =>
        string({ maxLength: 40 }).map((text) => ({
          encoding: OutputEncoding.RawQuickJsJsonTokens,
          json: JSON.stringify([{ type: "string", value: text }]),
          type,
        }))
      )
    );

    await assert(
      property(array(recordArb, { maxLength: 20 }), (records) => {
        const payload = encodeOutputBatch(records, 1000);
        const decoded = decodeOutputBatch(payload);
        expect(decoded).toHaveLength(records.length);
        expect(
          records.every((input, index) =>
            matchesDecodedRecord(input, decoded[index])
          )
        ).toBe(true);
      }),
      { numRuns: 150 }
    );
  });

  it("handles arbitrary byte buffers safely without crashing the process", async () => {
    await assert(
      property(
        uint8Array({ maxLength: 128 }),
        integer({ max: 10, min: 0 }),
        (bytes, count) => {
          const { buffer } = bytes.slice();
          const isValidHeader = isValidOutputBatchHeader(
            buffer,
            buffer.byteLength,
            count
          );
          expect(typeof isValidHeader).toBe("boolean");

          let thrownError: unknown = null;
          try {
            decodeOutputBatch({
              buffer,
              byteLength: buffer.byteLength,
              count,
            });
          } catch (error) {
            thrownError = error;
          }
          expect(thrownError === null || thrownError instanceof Error).toBe(
            true
          );
        }
      ),
      { numRuns: 200 }
    );
  });
});
