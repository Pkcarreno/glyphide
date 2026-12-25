import { deflateSync, Inflate } from "fflate";

const BYTE_CHUNK_SIZE = 8192;
// Keep compressed input slices small so a 1032:1 DEFLATE block cannot expand
// megabytes inside a single synchronous Inflate.push() call before ondata fires.
const INFLATE_CHUNK_SIZE = 64;

/**
 * Maximum number of decompressed UTF-8 bytes allowed when decoding a share URL payload.
 *
 * @public
 */
export const MAX_DECOMPRESSED_BYTES = 524_288;

function convertBytesToBinaryString(bytes: Uint8Array): string {
  // Chunk bytes so spreading into String.fromCharCode stays under JS engine argument limits.
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += BYTE_CHUNK_SIZE) {
    chunks.push(
      String.fromCharCode(...bytes.subarray(offset, offset + BYTE_CHUNK_SIZE))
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

function inflateWithByteLimit(
  bytes: Uint8Array,
  maxBytes: number
): Uint8Array | null {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let isLimitExceeded = false;

  const inflator = new Inflate((chunk) => {
    if (isLimitExceeded) {
      return;
    }
    totalBytes += chunk.length;
    if (totalBytes > maxBytes) {
      isLimitExceeded = true;
      return;
    }
    if (chunk.length > 0) {
      chunks.push(chunk);
    }
  });

  if (bytes.length === 0) {
    inflator.push(bytes, true);
  } else {
    for (let offset = 0; offset < bytes.length; offset += INFLATE_CHUNK_SIZE) {
      const end = Math.min(offset + INFLATE_CHUNK_SIZE, bytes.length);
      inflator.push(bytes.subarray(offset, end), end >= bytes.length);
      if (isLimitExceeded) {
        return null;
      }
    }
  }

  if (isLimitExceeded) {
    return null;
  }

  const output = new Uint8Array(totalBytes);
  let writeOffset = 0;
  for (const chunk of chunks) {
    output.set(chunk, writeOffset);
    writeOffset += chunk.length;
  }
  return output;
}

/**
 * Decodes a URL-safe base64 string previously produced by {@link encodePayload}.
 * Returns `null` when the input is malformed, the bytes are not valid
 * deflate-compressed UTF-8, or the decompressed output exceeds
 * {@link MAX_DECOMPRESSED_BYTES}.
 *
 * @public
 */
export function decodePayload(value: string): string | null {
  try {
    const standardBase64 = fromUrlSafeBase64(value);
    const binaryString = atob(standardBase64);
    const bytes = Uint8Array.from(binaryString, (c) => c.charCodeAt(0));
    const decompressed = inflateWithByteLimit(bytes, MAX_DECOMPRESSED_BYTES);
    if (decompressed === null) {
      return null;
    }
    return new TextDecoder().decode(decompressed);
  } catch {
    return null;
  }
}
