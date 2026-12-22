/**
 * Zero-dependency deterministic little-endian binary codec for ENGINE.OUTPUT_BATCH.
 */

import type { EngineOutputBatchPayload } from "./types.ts";

/**
 * First magic byte ('G') of the binary batch header.
 *
 * @public
 */
export const OUTPUT_BATCH_MAGIC_BYTE_0 = 0x47;

/**
 * Second magic byte ('L') of the binary batch header.
 *
 * @public
 */
export const OUTPUT_BATCH_MAGIC_BYTE_1 = 0x4c;

/**
 * Wire format version for ENGINE.OUTPUT_BATCH payloads.
 *
 * @public
 */
export const OUTPUT_BATCH_VERSION = 1;

/**
 * Fixed byte length of the batch header.
 *
 * @public
 */
export const OUTPUT_BATCH_HEADER_BYTE_LENGTH = 16;

/**
 * Fixed byte length of each per-record header before optional custom type and payload bytes.
 *
 * @public
 */
export const OUTPUT_BATCH_RECORD_HEADER_BYTE_LENGTH = 10;

const OUTPUT_BATCH_RESERVED_FLAGS = 0;
const CUSTOM_TYPE_LENGTH_BYTE_LENGTH = 2;
const TOKEN_COUNT_BYTE_LENGTH = 2;
const UINT32_BYTE_LENGTH = 4;
const INT32_BYTE_LENGTH = 4;
const FLOAT64_BYTE_LENGTH = 8;
const MAX_UINT16 = 0xff_ff;
const MAX_UINT32 = 0xff_ff_ff_ff;
const INT32_MIN = -2_147_483_648;
const INT32_MAX = 2_147_483_647;
const DEFAULT_INITIAL_CAPACITY_BYTES = 8 * 1024;
const FLUSH_RETAIN_BUFFER_MAX_BYTES = 4096;
const ENCODE_INTO_CHAR_LIMIT = 16_384;
const BIGINT_DECIMAL_REGEX = /^-?\d+$/u;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

/**
 * Numeric codes for known engine output types stored in record headers.
 *
 * @public
 */
export const OutputTypeCode = {
  Assert: 12,
  Count: 11,
  Custom: 255,
  Debug: 4,
  Error: 2,
  Group: 6,
  GroupCollapsed: 7,
  GroupEnd: 8,
  Info: 3,
  Log: 0,
  Stderr: 15,
  Stdout: 14,
  System: 16,
  Table: 5,
  TimeEnd: 10,
  TimeLog: 9,
  Trace: 13,
  Warn: 1,
} as const;

export type OutputTypeCode =
  (typeof OutputTypeCode)[keyof typeof OutputTypeCode];

/**
 * Payload encoding discriminant stored in each record header.
 *
 * @public
 */
export const OutputEncoding = {
  BinaryPrimitiveTokens: 1,
  PlainUtf8Text: 0,
  RawQuickJsJsonTokens: 2,
} as const;

export type OutputEncoding =
  (typeof OutputEncoding)[keyof typeof OutputEncoding];

/**
 * Tag bytes for values inside a BinaryPrimitiveTokens payload.
 *
 * @public
 */
export const PrimitiveTokenTag = {
  BigInt: 7,
  BoolFalse: 2,
  BoolTrue: 3,
  Float64: 5,
  Int32: 4,
  Null: 0,
  String: 6,
  Undefined: 1,
} as const;

export type PrimitiveTokenTag =
  (typeof PrimitiveTokenTag)[keyof typeof PrimitiveTokenTag];

/**
 * JavaScript primitive values accepted by BinaryPrimitiveTokens encoding.
 *
 * @public
 */
export type OutputPrimitiveValue =
  null | undefined | boolean | number | string | bigint;

/**
 * Decoded token shape matching QuickJS primitive ConsoleToken entries.
 *
 * @public
 */
export type PrimitiveConsoleToken =
  | { type: "bigint"; value: string }
  | { type: "boolean"; value: boolean }
  | { type: "null" }
  | { type: "number"; value: number }
  | { type: "string"; value: string }
  | { type: "undefined" };

/**
 * Parsed metadata from the 16-byte batch header.
 *
 * @public
 */
export interface OutputBatchHeader {
  baseTimestampMs: number;
  flags: number;
  recordCount: number;
  version: number;
}

/**
 * Record header paired with a zero-copy view of its encoded payload bytes.
 *
 * @public
 */
export interface OutputBatchRawRecord {
  encoding: OutputEncoding;
  payloadBytes: Uint8Array;
  timestampMs: number;
  type: string;
  typeCode: OutputTypeCode;
}

/**
 * Fully decoded output record returned by decodeOutputBatch.
 *
 * @public
 */
export interface DecodedOutputRecord {
  data: unknown;
  encoding: OutputEncoding;
  timestampMs: number;
  type: string;
  typeCode: OutputTypeCode;
}

/**
 * Discriminated input record accepted by OutputBatchWriter.appendRecord and encodeOutputBatch.
 *
 * @public
 */
export type OutputBatchRecordInput =
  | {
      encoding: typeof OutputEncoding.PlainUtf8Text;
      text: string;
      timestampMs?: number;
      type: string;
    }
  | {
      encoding: typeof OutputEncoding.BinaryPrimitiveTokens;
      timestampMs?: number;
      type: string;
      values: readonly OutputPrimitiveValue[];
    }
  | {
      encoding: typeof OutputEncoding.RawQuickJsJsonTokens;
      json: string;
      timestampMs?: number;
      type: string;
    };

/**
 * Options for constructing an OutputBatchWriter.
 *
 * @public
 */
export interface OutputBatchWriterOptions {
  /** Starting allocation size in bytes for the internal backing buffer. */
  initialCapacityBytes?: number;
}

const TYPE_NAME_TO_CODE = new Map<string, OutputTypeCode>([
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
]);

const TYPE_CODE_TO_METADATA = new Map<
  number,
  { type: string; typeCode: OutputTypeCode }
>(
  Array.from(TYPE_NAME_TO_CODE.entries(), ([type, typeCode]) => [
    typeCode,
    { type, typeCode },
  ])
);

function isOutputEncoding(value: number): value is OutputEncoding {
  return (
    value === OutputEncoding.PlainUtf8Text ||
    value === OutputEncoding.BinaryPrimitiveTokens ||
    value === OutputEncoding.RawQuickJsJsonTokens
  );
}

function isInt32Encodable(value: number): boolean {
  // Reject -0 so negative zero survives round-trips via Float64.
  return (
    !Object.is(value, -0) &&
    Number.isInteger(value) &&
    value >= INT32_MIN &&
    value <= INT32_MAX
  );
}

function computeTimestampDeltaMs(
  timestampMs: number,
  baseTimestampMs: number
): number {
  const rawDelta = Math.round(timestampMs - baseTimestampMs);
  if (rawDelta <= 0) {
    return 0;
  }
  if (rawDelta >= MAX_UINT32) {
    return MAX_UINT32;
  }
  return rawDelta;
}

function validateTimestampMs(timestampMs: number): void {
  if (!Number.isFinite(timestampMs)) {
    throw new RangeError("Output batch timestamp must be a finite number.");
  }
}

function writeBatchHeader(
  view: DataView,
  recordCount: number,
  baseTimestampMs: number
): void {
  view.setUint8(0, OUTPUT_BATCH_MAGIC_BYTE_0);
  view.setUint8(1, OUTPUT_BATCH_MAGIC_BYTE_1);
  view.setUint8(2, OUTPUT_BATCH_VERSION);
  view.setUint8(3, OUTPUT_BATCH_RESERVED_FLAGS);
  view.setUint32(4, recordCount, true);
  view.setFloat64(8, baseTimestampMs, true);
}

interface WritableBatchState {
  baseTimestampMs: number | null;
  buffer: ArrayBuffer | null;
  bytes: Uint8Array | null;
  cursor: number;
  initialCapacityBytes: number;
  recordCount: number;
  view: DataView | null;
}

function ensureCapacity(
  state: WritableBatchState,
  additionalBytes: number
): { buffer: ArrayBuffer; bytes: Uint8Array; view: DataView } {
  const required = state.cursor + additionalBytes;
  if (state.buffer && state.bytes && state.view) {
    if (required <= state.buffer.byteLength) {
      return { buffer: state.buffer, bytes: state.bytes, view: state.view };
    }
    const nextSize = Math.max(state.buffer.byteLength * 2, required);
    const nextBuffer = new ArrayBuffer(nextSize);
    const nextBytes = new Uint8Array(nextBuffer);
    nextBytes.set(state.bytes.subarray(0, state.cursor));
    state.buffer = nextBuffer;
    state.bytes = nextBytes;
    state.view = new DataView(nextBuffer);
    return { buffer: nextBuffer, bytes: nextBytes, view: state.view };
  }

  const nextSize = Math.max(state.initialCapacityBytes, required);
  const nextBuffer = new ArrayBuffer(nextSize);
  const nextBytes = new Uint8Array(nextBuffer);
  state.buffer = nextBuffer;
  state.bytes = nextBytes;
  state.view = new DataView(nextBuffer);
  return { buffer: nextBuffer, bytes: nextBytes, view: state.view };
}

function writeUtf8Bytes(state: WritableBatchState, text: string): number {
  if (text.length === 0) {
    return 0;
  }
  if (text.length <= ENCODE_INTO_CHAR_LIMIT) {
    const { bytes } = ensureCapacity(state, text.length * 3);
    const { written } = utf8Encoder.encodeInto(
      text,
      bytes.subarray(state.cursor)
    );
    state.cursor += written;
    return written;
  }
  const encoded = utf8Encoder.encode(text);
  const { bytes } = ensureCapacity(state, encoded.byteLength);
  bytes.set(encoded, state.cursor);
  state.cursor += encoded.byteLength;
  return encoded.byteLength;
}

function writeLengthPrefixedUtf8(
  state: WritableBatchState,
  text: string
): void {
  const { view } = ensureCapacity(state, UINT32_BYTE_LENGTH);
  const lengthOffset = state.cursor;
  state.cursor += UINT32_BYTE_LENGTH;
  const byteLength = writeUtf8Bytes(state, text);
  if (byteLength > MAX_UINT32) {
    throw new RangeError("UTF-8 payload exceeds uint32 limit.");
  }
  const currentView = state.view ?? view;
  currentView.setUint32(lengthOffset, byteLength, true);
}

function writePrimitiveValue(
  state: WritableBatchState,
  value: OutputPrimitiveValue
): void {
  if (value === null) {
    const { view } = ensureCapacity(state, 1);
    view.setUint8(state.cursor, PrimitiveTokenTag.Null);
    state.cursor += 1;
    return;
  }
  if (value === undefined) {
    const { view } = ensureCapacity(state, 1);
    view.setUint8(state.cursor, PrimitiveTokenTag.Undefined);
    state.cursor += 1;
    return;
  }

  switch (typeof value) {
    case "boolean": {
      const { view } = ensureCapacity(state, 1);
      view.setUint8(
        state.cursor,
        value ? PrimitiveTokenTag.BoolTrue : PrimitiveTokenTag.BoolFalse
      );
      state.cursor += 1;
      return;
    }
    case "number": {
      if (isInt32Encodable(value)) {
        const { view } = ensureCapacity(state, 1 + INT32_BYTE_LENGTH);
        view.setUint8(state.cursor, PrimitiveTokenTag.Int32);
        view.setInt32(state.cursor + 1, value, true);
        state.cursor += 1 + INT32_BYTE_LENGTH;
        return;
      }
      const { view } = ensureCapacity(state, 1 + FLOAT64_BYTE_LENGTH);
      view.setUint8(state.cursor, PrimitiveTokenTag.Float64);
      view.setFloat64(state.cursor + 1, value, true);
      state.cursor += 1 + FLOAT64_BYTE_LENGTH;
      return;
    }
    case "string": {
      const { view } = ensureCapacity(state, 1);
      view.setUint8(state.cursor, PrimitiveTokenTag.String);
      state.cursor += 1;
      writeLengthPrefixedUtf8(state, value);
      return;
    }
    case "bigint": {
      const { view } = ensureCapacity(state, 1);
      view.setUint8(state.cursor, PrimitiveTokenTag.BigInt);
      state.cursor += 1;
      writeLengthPrefixedUtf8(state, String(value));
      return;
    }
    default:
      throw new TypeError(
        "BinaryPrimitiveTokens accepts only primitive values."
      );
  }
}

function writeRecordHeader(
  state: WritableBatchState,
  type: string,
  encoding: OutputEncoding,
  timestampMs: number
): number {
  if (typeof type !== "string") {
    throw new TypeError("Output record type must be a string.");
  }
  validateTimestampMs(timestampMs);

  if (state.baseTimestampMs === null) {
    state.baseTimestampMs = timestampMs;
    state.cursor = OUTPUT_BATCH_HEADER_BYTE_LENGTH;
  }

  const typeCode = resolveOutputTypeCode(type);
  const timestampDeltaMs = computeTimestampDeltaMs(
    timestampMs,
    state.baseTimestampMs
  );
  const { view } = ensureCapacity(
    state,
    OUTPUT_BATCH_RECORD_HEADER_BYTE_LENGTH
  );
  const headerOffset = state.cursor;
  view.setUint8(headerOffset, typeCode);
  view.setUint8(headerOffset + 1, encoding);
  view.setUint32(headerOffset + 2, timestampDeltaMs, true);
  view.setUint32(headerOffset + 6, 0, true);
  state.cursor += OUTPUT_BATCH_RECORD_HEADER_BYTE_LENGTH;

  if (typeCode === OutputTypeCode.Custom) {
    const { view: customView } = ensureCapacity(
      state,
      CUSTOM_TYPE_LENGTH_BYTE_LENGTH
    );
    const customLengthOffset = state.cursor;
    state.cursor += CUSTOM_TYPE_LENGTH_BYTE_LENGTH;
    const customByteLength = writeUtf8Bytes(state, type);
    if (customByteLength > MAX_UINT16) {
      throw new RangeError("Custom output type exceeds 65535 UTF-8 bytes.");
    }
    (state.view ?? customView).setUint16(
      customLengthOffset,
      customByteLength,
      true
    );
  }

  return headerOffset + 6;
}

function withRollback(state: WritableBatchState, action: () => void): void {
  const previousCursor = state.cursor;
  const previousRecordCount = state.recordCount;
  const previousBaseTimestampMs = state.baseTimestampMs;
  try {
    action();
  } catch (error) {
    state.cursor = previousCursor;
    state.recordCount = previousRecordCount;
    state.baseTimestampMs = previousBaseTimestampMs;
    throw error;
  }
}

function appendUtf8Record(
  state: WritableBatchState,
  type: string,
  encoding:
    | typeof OutputEncoding.PlainUtf8Text
    | typeof OutputEncoding.RawQuickJsJsonTokens,
  text: string,
  timestampMs: number,
  payloadLabel: string
): void {
  withRollback(state, () => {
    if (typeof text !== "string") {
      throw new TypeError(`${payloadLabel} payload must be a string.`);
    }
    const payloadLengthOffset = writeRecordHeader(
      state,
      type,
      encoding,
      timestampMs
    );
    const payloadStart = state.cursor;
    const payloadByteLength = writeUtf8Bytes(state, text);
    if (payloadByteLength > MAX_UINT32) {
      throw new RangeError("Output record payload exceeds uint32 limit.");
    }
    state.view?.setUint32(
      payloadLengthOffset,
      state.cursor - payloadStart,
      true
    );
    state.recordCount += 1;
  });
}

function appendPrimitiveTokensRecord(
  state: WritableBatchState,
  type: string,
  values: readonly OutputPrimitiveValue[],
  timestampMs: number
): void {
  withRollback(state, () => {
    if (!Array.isArray(values)) {
      throw new TypeError("BinaryPrimitiveTokens values must be an array.");
    }
    if (values.length > MAX_UINT16) {
      throw new RangeError("BinaryPrimitiveTokens count exceeds 65535 tokens.");
    }
    const payloadLengthOffset = writeRecordHeader(
      state,
      type,
      OutputEncoding.BinaryPrimitiveTokens,
      timestampMs
    );
    const payloadStart = state.cursor;
    const { view } = ensureCapacity(state, TOKEN_COUNT_BYTE_LENGTH);
    view.setUint16(state.cursor, values.length, true);
    state.cursor += TOKEN_COUNT_BYTE_LENGTH;
    for (const value of values) {
      writePrimitiveValue(state, value);
    }
    const payloadByteLength = state.cursor - payloadStart;
    if (payloadByteLength > MAX_UINT32) {
      throw new RangeError("Output record payload exceeds uint32 limit.");
    }
    state.view?.setUint32(payloadLengthOffset, payloadByteLength, true);
    state.recordCount += 1;
  });
}

function appendRecordInput(
  state: WritableBatchState,
  record: OutputBatchRecordInput,
  defaultTimestampMs?: number
): void {
  const timestampMs = record.timestampMs ?? defaultTimestampMs ?? Date.now();
  switch (record.encoding) {
    case OutputEncoding.PlainUtf8Text:
      appendUtf8Record(
        state,
        record.type,
        OutputEncoding.PlainUtf8Text,
        record.text,
        timestampMs,
        "PlainUtf8Text"
      );
      return;
    case OutputEncoding.BinaryPrimitiveTokens:
      appendPrimitiveTokensRecord(
        state,
        record.type,
        record.values,
        timestampMs
      );
      return;
    case OutputEncoding.RawQuickJsJsonTokens:
      appendUtf8Record(
        state,
        record.type,
        OutputEncoding.RawQuickJsJsonTokens,
        record.json,
        timestampMs,
        "RawQuickJsJsonTokens"
      );
      return;
    default:
      throw new RangeError("Unsupported output record encoding.");
  }
}

function decodeLengthPrefixedUtf8(
  view: DataView,
  bytes: Uint8Array,
  cursor: number,
  label: string
): { nextCursor: number; text: string } {
  if (cursor + UINT32_BYTE_LENGTH > bytes.byteLength) {
    throw new RangeError(`Truncated ${label} length in output payload.`);
  }
  const byteLength = view.getUint32(cursor, true);
  const start = cursor + UINT32_BYTE_LENGTH;
  const end = start + byteLength;
  if (end > bytes.byteLength) {
    throw new RangeError(`Truncated ${label} bytes in output payload.`);
  }
  return {
    nextCursor: end,
    text: utf8Decoder.decode(bytes.subarray(start, end)),
  };
}

function decodeSinglePrimitiveToken(
  view: DataView,
  bytes: Uint8Array,
  cursor: number
): { nextCursor: number; token: PrimitiveConsoleToken } {
  if (cursor >= bytes.byteLength) {
    throw new RangeError("Truncated primitive token tag in output payload.");
  }
  const tag = view.getUint8(cursor);
  const valueOffset = cursor + 1;

  switch (tag) {
    case PrimitiveTokenTag.Null:
      return { nextCursor: valueOffset, token: { type: "null" } };
    case PrimitiveTokenTag.Undefined:
      return { nextCursor: valueOffset, token: { type: "undefined" } };
    case PrimitiveTokenTag.BoolFalse:
      return {
        nextCursor: valueOffset,
        token: { type: "boolean", value: false },
      };
    case PrimitiveTokenTag.BoolTrue:
      return {
        nextCursor: valueOffset,
        token: { type: "boolean", value: true },
      };
    case PrimitiveTokenTag.Int32:
      if (valueOffset + INT32_BYTE_LENGTH > bytes.byteLength) {
        throw new RangeError("Truncated int32 token in output payload.");
      }
      return {
        nextCursor: valueOffset + INT32_BYTE_LENGTH,
        token: { type: "number", value: view.getInt32(valueOffset, true) },
      };
    case PrimitiveTokenTag.Float64:
      if (valueOffset + FLOAT64_BYTE_LENGTH > bytes.byteLength) {
        throw new RangeError("Truncated float64 token in output payload.");
      }
      return {
        nextCursor: valueOffset + FLOAT64_BYTE_LENGTH,
        token: { type: "number", value: view.getFloat64(valueOffset, true) },
      };
    case PrimitiveTokenTag.String: {
      const decoded = decodeLengthPrefixedUtf8(
        view,
        bytes,
        valueOffset,
        "string token"
      );
      return {
        nextCursor: decoded.nextCursor,
        token: { type: "string", value: decoded.text },
      };
    }
    case PrimitiveTokenTag.BigInt: {
      const decoded = decodeLengthPrefixedUtf8(
        view,
        bytes,
        valueOffset,
        "bigint token"
      );
      if (!BIGINT_DECIMAL_REGEX.test(decoded.text)) {
        throw new SyntaxError("Invalid bigint decimal text in output payload.");
      }
      return {
        nextCursor: decoded.nextCursor,
        token: { type: "bigint", value: decoded.text },
      };
    }
    default:
      throw new RangeError(`Unknown primitive token tag: ${tag}.`);
  }
}

function decodePrimitiveTokensPayload(
  bytes: Uint8Array
): PrimitiveConsoleToken[] {
  if (bytes.byteLength < TOKEN_COUNT_BYTE_LENGTH) {
    throw new RangeError("Truncated primitive token count in output payload.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tokenCount = view.getUint16(0, true);
  let cursor = TOKEN_COUNT_BYTE_LENGTH;
  const tokens: PrimitiveConsoleToken[] = [];

  for (let index = 0; index < tokenCount; index += 1) {
    const decoded = decodeSinglePrimitiveToken(view, bytes, cursor);
    tokens.push(decoded.token);
    cursor = decoded.nextCursor;
  }

  if (cursor !== bytes.byteLength) {
    throw new RangeError(
      "Primitive token payload contains trailing unread bytes."
    );
  }

  return tokens;
}

/**
 * Maps an output type string to its compact header code.
 *
 * @public
 */
export function resolveOutputTypeCode(type: string): OutputTypeCode {
  return TYPE_NAME_TO_CODE.get(type) ?? OutputTypeCode.Custom;
}

/**
 * Maps a numeric header type code back to its canonical output type string.
 * Returns undefined for OutputTypeCode.Custom and unknown codes.
 *
 * @public
 */
export function resolveOutputTypeName(typeCode: number): string | undefined {
  return TYPE_CODE_TO_METADATA.get(typeCode)?.type;
}

/**
 * Validates a binary batch header against payload metadata in O(1).
 *
 * @public
 */
export function isValidOutputBatchHeader(
  buffer: ArrayBuffer,
  byteLength: number,
  expectedCount: number
): boolean {
  if (
    !(
      buffer instanceof ArrayBuffer &&
      Number.isInteger(byteLength) &&
      Number.isInteger(expectedCount)
    ) ||
    byteLength < OUTPUT_BATCH_HEADER_BYTE_LENGTH ||
    expectedCount < 0 ||
    byteLength > buffer.byteLength
  ) {
    return false;
  }

  const minExpectedBytes =
    OUTPUT_BATCH_HEADER_BYTE_LENGTH +
    expectedCount * OUTPUT_BATCH_RECORD_HEADER_BYTE_LENGTH;
  if (byteLength < minExpectedBytes) {
    return false;
  }

  const view = new DataView(buffer, 0, byteLength);
  if (
    view.getUint8(0) !== OUTPUT_BATCH_MAGIC_BYTE_0 ||
    view.getUint8(1) !== OUTPUT_BATCH_MAGIC_BYTE_1 ||
    view.getUint8(2) !== OUTPUT_BATCH_VERSION ||
    view.getUint8(3) !== OUTPUT_BATCH_RESERVED_FLAGS ||
    view.getUint32(4, true) !== expectedCount
  ) {
    return false;
  }

  return Number.isFinite(view.getFloat64(8, true));
}

/**
 * Reads and validates the 16-byte header of an ENGINE.OUTPUT_BATCH payload.
 *
 * @public
 */
export function readOutputBatchHeader(
  payload: EngineOutputBatchPayload
): OutputBatchHeader {
  if (
    !isValidOutputBatchHeader(payload.buffer, payload.byteLength, payload.count)
  ) {
    throw new RangeError("Invalid output batch header.");
  }
  const view = new DataView(payload.buffer, 0, payload.byteLength);
  return {
    baseTimestampMs: view.getFloat64(8, true),
    flags: view.getUint8(3),
    recordCount: view.getUint32(4, true),
    version: view.getUint8(2),
  };
}

/**
 * Parses record headers and returns zero-copy Uint8Array views over record payloads.
 *
 * @public
 */
export function readOutputBatchRecords(
  payload: EngineOutputBatchPayload
): OutputBatchRawRecord[] {
  const header = readOutputBatchHeader(payload);
  const view = new DataView(payload.buffer, 0, payload.byteLength);
  const records: OutputBatchRawRecord[] = [];
  let cursor = OUTPUT_BATCH_HEADER_BYTE_LENGTH;

  for (let index = 0; index < header.recordCount; index += 1) {
    if (cursor + OUTPUT_BATCH_RECORD_HEADER_BYTE_LENGTH > payload.byteLength) {
      throw new RangeError("Truncated record header in output batch.");
    }
    const rawTypeCode = view.getUint8(cursor);
    const rawEncoding = view.getUint8(cursor + 1);
    const timestampDeltaMs = view.getUint32(cursor + 2, true);
    const payloadByteLength = view.getUint32(cursor + 6, true);
    cursor += OUTPUT_BATCH_RECORD_HEADER_BYTE_LENGTH;

    if (!isOutputEncoding(rawEncoding)) {
      throw new RangeError(
        `Unsupported output record encoding: ${rawEncoding}.`
      );
    }

    let type: string;
    let typeCode: OutputTypeCode;
    if (rawTypeCode === OutputTypeCode.Custom) {
      if (cursor + CUSTOM_TYPE_LENGTH_BYTE_LENGTH > payload.byteLength) {
        throw new RangeError("Truncated custom type length in output batch.");
      }
      const customTypeByteLength = view.getUint16(cursor, true);
      cursor += CUSTOM_TYPE_LENGTH_BYTE_LENGTH;
      if (cursor + customTypeByteLength > payload.byteLength) {
        throw new RangeError("Truncated custom type bytes in output batch.");
      }
      type = utf8Decoder.decode(
        new Uint8Array(payload.buffer, cursor, customTypeByteLength)
      );
      cursor += customTypeByteLength;
      typeCode = OutputTypeCode.Custom;
    } else {
      const metadata = TYPE_CODE_TO_METADATA.get(rawTypeCode);
      if (metadata === undefined) {
        throw new RangeError(`Unknown output type code: ${rawTypeCode}.`);
      }
      ({ type, typeCode } = metadata);
    }

    if (cursor + payloadByteLength > payload.byteLength) {
      throw new RangeError("Output record payload exceeds batch bounds.");
    }
    const payloadBytes = new Uint8Array(
      payload.buffer,
      cursor,
      payloadByteLength
    );
    cursor += payloadByteLength;

    records.push({
      encoding: rawEncoding,
      payloadBytes,
      timestampMs: header.baseTimestampMs + timestampDeltaMs,
      type,
      typeCode,
    });
  }

  if (cursor !== payload.byteLength) {
    throw new RangeError("Output batch contains trailing unread bytes.");
  }

  return records;
}

/**
 * Decodes a single encoded record payload view into its runtime JS representation.
 *
 * @public
 */
export function decodeOutputPayload(
  encoding: OutputEncoding,
  bytes: Uint8Array
): unknown {
  switch (encoding) {
    case OutputEncoding.PlainUtf8Text:
      return utf8Decoder.decode(bytes);
    case OutputEncoding.BinaryPrimitiveTokens:
      return decodePrimitiveTokensPayload(bytes);
    case OutputEncoding.RawQuickJsJsonTokens:
      return JSON.parse(utf8Decoder.decode(bytes));
    default:
      throw new RangeError(`Unsupported output record encoding: ${encoding}.`);
  }
}

/**
 * Decodes all records inside an ENGINE.OUTPUT_BATCH payload.
 *
 * @public
 */
export function decodeOutputBatch(
  payload: EngineOutputBatchPayload
): DecodedOutputRecord[] {
  const rawRecords = readOutputBatchRecords(payload);
  return rawRecords.map((record) => ({
    data: decodeOutputPayload(record.encoding, record.payloadBytes),
    encoding: record.encoding,
    timestampMs: record.timestampMs,
    type: record.type,
    typeCode: record.typeCode,
  }));
}

/**
 * Incremental writer for ENGINE.OUTPUT_BATCH binary frames.
 *
 * @public
 */
export class OutputBatchWriter {
  readonly #state: WritableBatchState;

  constructor(options: OutputBatchWriterOptions = {}) {
    const initialCapacityBytes =
      options.initialCapacityBytes ?? DEFAULT_INITIAL_CAPACITY_BYTES;
    if (!Number.isInteger(initialCapacityBytes) || initialCapacityBytes <= 0) {
      throw new RangeError("Writer capacity must be a positive integer.");
    }

    this.#state = {
      baseTimestampMs: null,
      buffer: null,
      bytes: null,
      cursor: 0,
      initialCapacityBytes,
      recordCount: 0,
      view: null,
    };
  }

  /** Number of buffered output records. */
  get count(): number {
    return this.#state.recordCount;
  }

  /** Total encoded byte length including the 16-byte header, or 0 when empty. */
  get byteLength(): number {
    return this.#state.recordCount === 0 ? 0 : this.#state.cursor;
  }

  /** Whether no output records are currently buffered. */
  get isEmpty(): boolean {
    return this.#state.recordCount === 0;
  }

  /** Appends a plain UTF-8 text record. */
  appendPlainText(type: string, text: string, timestampMs?: number): void {
    appendUtf8Record(
      this.#state,
      type,
      OutputEncoding.PlainUtf8Text,
      text,
      timestampMs ?? Date.now(),
      "PlainUtf8Text"
    );
  }

  /** Appends a BinaryPrimitiveTokens record without JSON serialization. */
  appendPrimitiveTokens(
    type: string,
    values: readonly OutputPrimitiveValue[],
    timestampMs?: number
  ): void {
    appendPrimitiveTokensRecord(
      this.#state,
      type,
      values,
      timestampMs ?? Date.now()
    );
  }

  /** Appends a RawQuickJsJsonTokens record without parsing JSON. */
  appendRawJsonTokens(type: string, json: string, timestampMs?: number): void {
    appendUtf8Record(
      this.#state,
      type,
      OutputEncoding.RawQuickJsJsonTokens,
      json,
      timestampMs ?? Date.now(),
      "RawQuickJsJsonTokens"
    );
  }

  /** Appends a discriminated output record input. */
  appendRecord(record: OutputBatchRecordInput): void {
    appendRecordInput(this.#state, record);
  }

  /**
   * Finalizes the current batch into an immutable payload and resets the writer.
   * Returns null when the writer is empty.
   */
  flush(): EngineOutputBatchPayload | null {
    const state = this.#state;
    if (
      state.recordCount === 0 ||
      state.baseTimestampMs === null ||
      !state.buffer ||
      !state.bytes ||
      !state.view
    ) {
      return null;
    }

    const usedBytes = state.cursor;
    const count = state.recordCount;
    writeBatchHeader(state.view, count, state.baseTimestampMs);

    let outputBuffer: ArrayBuffer;
    if (
      usedBytes >= state.buffer.byteLength / 2 ||
      state.buffer.byteLength <= FLUSH_RETAIN_BUFFER_MAX_BYTES
    ) {
      // Hand over ownership directly so later writes never mutate this frame.
      outputBuffer = state.buffer;
      state.buffer = null;
      state.bytes = null;
      state.view = null;
    } else {
      outputBuffer = state.bytes.slice(0, usedBytes).buffer;
      if (state.buffer.byteLength > state.initialCapacityBytes) {
        state.buffer = null;
        state.bytes = null;
        state.view = null;
      }
    }

    state.cursor = 0;
    state.recordCount = 0;
    state.baseTimestampMs = null;

    return {
      buffer: outputBuffer,
      byteLength: usedBytes,
      count,
    };
  }

  /** Discards buffered records without allocating or flushing a payload. */
  reset(): void {
    this.#state.cursor = 0;
    this.#state.recordCount = 0;
    this.#state.baseTimestampMs = null;
    if (
      this.#state.buffer &&
      this.#state.buffer.byteLength > this.#state.initialCapacityBytes
    ) {
      this.#state.buffer = null;
      this.#state.bytes = null;
      this.#state.view = null;
    }
  }
}

/**
 * Encodes a complete array of output records into a binary batch payload.
 * Returns a valid 16-byte empty batch when `records` is empty.
 *
 * @public
 */
export function encodeOutputBatch(
  records: readonly OutputBatchRecordInput[],
  baseTimestampMs?: number
): EngineOutputBatchPayload {
  if (baseTimestampMs !== undefined) {
    validateTimestampMs(baseTimestampMs);
  }

  if (records.length === 0) {
    const buffer = new ArrayBuffer(OUTPUT_BATCH_HEADER_BYTE_LENGTH);
    writeBatchHeader(new DataView(buffer), 0, baseTimestampMs ?? 0);
    return {
      buffer,
      byteLength: OUTPUT_BATCH_HEADER_BYTE_LENGTH,
      count: 0,
    };
  }

  const state: WritableBatchState = {
    baseTimestampMs: baseTimestampMs ?? null,
    buffer: null,
    bytes: null,
    cursor: baseTimestampMs === undefined ? 0 : OUTPUT_BATCH_HEADER_BYTE_LENGTH,
    initialCapacityBytes: DEFAULT_INITIAL_CAPACITY_BYTES,
    recordCount: 0,
    view: null,
  };

  for (const record of records) {
    appendRecordInput(state, record, baseTimestampMs);
  }

  const { buffer, view } = ensureCapacity(state, 0);
  writeBatchHeader(view, state.recordCount, state.baseTimestampMs ?? 0);

  return {
    buffer,
    byteLength: state.cursor,
    count: state.recordCount,
  };
}
