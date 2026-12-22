import { assert, integer, property, string } from "fast-check";
import { describe, expect, it } from "vitest";
import { decodePayload, encodePayload } from "./codec.ts";

const URL_UNSAFE_CHARS = /[+/=]/u;

function createIncompressibleText(seed: number, length: number): string {
  let state = (Math.abs(Math.trunc(seed)) % 2_147_483_646) + 1;
  const chars: string[] = new Array<string>(length);
  for (let i = 0; i < length; i += 1) {
    state = (state * 48_271) % 2_147_483_647;
    chars[i] = String.fromCharCode(0x20 + (state % 95));
  }
  return chars.join("");
}

describe("codec property fuzzing", () => {
  it("round-trips arbitrary UTF-8 strings with URL-safe encoding", async () => {
    await assert(
      property(string({ maxLength: 4000 }), (input) => {
        const encoded = encodePayload(input);
        expect(encoded).not.toMatch(URL_UNSAFE_CHARS);
        expect(decodePayload(encoded)).toBe(input);
      }),
      { numRuns: 100 }
    );
  });

  it("returns string or null without throwing on arbitrary decode input", async () => {
    await assert(
      property(string({ maxLength: 2000 }), (corrupted) => {
        const result = decodePayload(corrupted);
        expect(result === null || typeof result === "string").toBe(true);
      }),
      { numRuns: 200 }
    );
  });

  it("encodes large incompressible payloads without stack overflow", async () => {
    await assert(
      property(integer({ max: 10_000, min: 1 }), (seed) => {
        const largeInput = createIncompressibleText(seed, 200_000);
        const encoded = encodePayload(largeInput);
        expect(encoded).not.toMatch(URL_UNSAFE_CHARS);
        expect(decodePayload(encoded)).toBe(largeInput);
      }),
      { numRuns: 3 }
    );
  });
});
