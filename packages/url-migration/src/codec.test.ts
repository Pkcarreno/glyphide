import { describe, expect, it } from "vitest";
import {
  decodePayload,
  encodePayload,
  MAX_DECOMPRESSED_BYTES,
} from "./codec.ts";

const URL_UNSAFE_CHARS = /[+/=]/u;
const MULTI_BYTE_TOKENS = ["é", "日本語", "🚀"];

function createLargeIncompressibleUtf8Payload(segmentCount: number): string {
  let state = 1_234_567;
  const segments: string[] = new Array<string>(segmentCount);
  for (let index = 0; index < segmentCount; index += 1) {
    state = (state * 48_271) % 2_147_483_647;
    if (index % 97 === 0) {
      segments[index] = MULTI_BYTE_TOKENS[state % MULTI_BYTE_TOKENS.length];
    } else {
      segments[index] = String.fromCharCode(0x20 + (state % 95));
    }
  }
  return segments.join("");
}

describe("codec", () => {
  it("encodes and decodes a string successfully", () => {
    const original = "console.log('Hello, World!');\nreturn 42;";
    const encoded = encodePayload(original);

    expect(encoded).not.toBe(original);
    expect(encoded.length).toBeGreaterThan(0);

    const decoded = decodePayload(encoded);
    expect(decoded).toBe(original);
  });

  it("handles empty strings", () => {
    const encoded = encodePayload("");
    const decoded = decodePayload(encoded);
    expect(decoded).toBe("");
  });

  it("returns null for invalid compressed input", () => {
    const decoded = decodePayload("not-valid-base64!!");
    expect(decoded).toBeNull();
  });

  it("produces URL-safe output (no +, /, or = characters)", () => {
    const original = "const x = 1;\nconst y = 2;\nconsole.log(x + y);";
    const encoded = encodePayload(original);
    expect(encoded).not.toMatch(URL_UNSAFE_CHARS);
  });

  it("matches the editor codec byte-for-byte for the same input", () => {
    const original = "console.log(1)";
    // Snapshot of the editor's fflate-codec output to guarantee encoder parity.
    // Both encoders must produce this exact string for the same input.
    const sharedEncoded = "S87PK87PSdXLyU_XMNQEAA";

    expect(encodePayload(original)).toBe(sharedEncoded);
    expect(decodePayload(sharedEncoded)).toBe(original);
  });

  it("round-trips a 200,000+ character incompressible UTF-8 payload without throwing RangeError", () => {
    const largePayload = createLargeIncompressibleUtf8Payload(200_000);
    expect(largePayload.length).toBeGreaterThanOrEqual(200_000);

    const encoded = encodePayload(largePayload);
    expect(encoded).not.toMatch(URL_UNSAFE_CHARS);
    expect(decodePayload(encoded)).toBe(largePayload);
  });

  it("exports MAX_DECOMPRESSED_BYTES set to 512 KB", () => {
    expect(MAX_DECOMPRESSED_BYTES).toBe(524_288);
  });

  it("returns null for a deflate bomb that expands past MAX_DECOMPRESSED_BYTES", () => {
    const bombPayload = "a".repeat(2 * 1024 * 1024);
    const encoded = encodePayload(bombPayload);

    expect(encoded.length).toBeLessThan(10_000);
    expect(decodePayload(encoded)).toBeNull();
  });

  it("allows payloads at the exact MAX_DECOMPRESSED_BYTES boundary and rejects one byte over", () => {
    const atLimit = "x".repeat(MAX_DECOMPRESSED_BYTES);
    const overLimit = "x".repeat(MAX_DECOMPRESSED_BYTES + 1);

    expect(decodePayload(encodePayload(atLimit))).toBe(atLimit);
    expect(decodePayload(encodePayload(overLimit))).toBeNull();
  });
});
