import { deflateSync, inflateSync } from "fflate";

const BINARY_CHUNK_SIZE = 8192;

/**
 * Converts compressed bytes to a binary string in fixed chunks.
 * Fixed chunks keep spread arguments below engine call-stack limits for large payloads.
 */
function convertBytesToBinaryString(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += BINARY_CHUNK_SIZE) {
    chunks.push(
      String.fromCharCode(...bytes.subarray(offset, offset + BINARY_CHUNK_SIZE))
    );
  }
  return chunks.join("");
}

/**
 * Reverses URL-safe base64 substitutions applied by {@link toUrlSafeBase64}.
 */
function fromUrlSafeBase64(value: string): string {
  return value.replace(/-/gu, "+").replace(/_/gu, "/");
}

/**
 * Converts standard base64 to URL-safe base64 by substituting
 * `+` → `-`, `/` → `_`, and stripping `=` padding.
 */
function toUrlSafeBase64(value: string): string {
  return value.replace(/\+/gu, "-").replace(/\//gu, "_").replace(/[=]/gu, "");
}

/**
 * Encodes a UTF-8 string into a URL-safe base64 of its deflate-compressed bytes.
 * This mirrors `apps/editor/src/core/adapters/fflate-codec.ts` exactly to
 * guarantee round-trip parity with the editor's share-URL codec.
 *
 * @public
 */
export function encodePayload(value: string): string {
  const bytes = new TextEncoder().encode(value);
  const compressed = deflateSync(bytes);
  const binaryString = convertBytesToBinaryString(compressed);
  return toUrlSafeBase64(btoa(binaryString));
}

/**
 * Decodes a URL-safe base64 string previously produced by {@link encodePayload}.
 * Returns `null` when the input is malformed or the bytes are not valid
 * deflate-compressed UTF-8.
 *
 * @public
 */
export function decodePayload(value: string): string | null {
  try {
    const standardBase64 = fromUrlSafeBase64(value);
    const binaryString = atob(standardBase64);
    const bytes = Uint8Array.from(binaryString, (c) => c.charCodeAt(0));
    const decompressed = inflateSync(bytes);
    return new TextDecoder().decode(decompressed);
  } catch {
    return null;
  }
}
