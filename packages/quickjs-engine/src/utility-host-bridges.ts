import type { QuickJSContext, QuickJSHandle } from "quickjs-emscripten-core";

const MAX_CRYPTO_RANDOM_BYTES = 65_536;
const BINARY_STRING_CHUNK_SIZE = 8192;

const sharedTextEncoder = new TextEncoder();
const sharedTextDecoder = new TextDecoder("utf-8");

interface UtilityHostBridgeOptions {
  /** Returns monotonic elapsed milliseconds since context creation. */
  getContextElapsedMs: () => number;
}

/**
 * Returns `bytes.buffer` directly when it matches `bytes` in offset and length.
 * Otherwise copies `bytes` into a new exact-length `ArrayBuffer`.
 */
export function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Copies bytes out of a guest QuickJS `ArrayBuffer` handle and disposes the lifetime.
 */
export function readGuestArrayBufferCopy(
  ctx: QuickJSContext,
  handle: QuickJSHandle
): Uint8Array<ArrayBuffer> {
  const lifetime = ctx.getArrayBuffer(handle);
  try {
    return new Uint8Array(lifetime.value);
  } finally {
    lifetime.dispose();
  }
}

function codeUnitsToBinaryString(units: Uint8Array | Uint16Array): string {
  let result = "";
  for (
    let offset = 0;
    offset < units.length;
    offset += BINARY_STRING_CHUNK_SIZE
  ) {
    const chunk = units.subarray(offset, offset + BINARY_STRING_CHUNK_SIZE);
    result += String.fromCharCode(...chunk);
  }
  return result;
}

function utf16BufferToString(bytes: Uint8Array): string {
  const evenByteLength = bytes.byteLength - (bytes.byteLength % 2);
  const units = new Uint16Array(
    bytes.buffer,
    bytes.byteOffset,
    evenByteLength / 2
  );
  return codeUnitsToBinaryString(units);
}

function stringToUtf16Buffer(text: string): ArrayBuffer {
  const units = new Uint16Array(text.length);
  for (let index = 0; index < text.length; index += 1) {
    units[index] = text.charCodeAt(index);
  }
  return units.buffer;
}

function readBridgeText(ctx: QuickJSContext, handle: QuickJSHandle): string {
  const valueType = ctx.typeof(handle);
  if (valueType === "string") {
    return ctx.getString(handle);
  }
  if (valueType === "undefined") {
    return "";
  }
  return utf16BufferToString(readGuestArrayBufferCopy(ctx, handle));
}

function serializeUrlParts(url: URL): string {
  return JSON.stringify([
    url.href,
    url.origin,
    url.protocol,
    url.username,
    url.password,
    url.host,
    url.hostname,
    url.port,
    url.pathname,
    url.search,
    url.hash,
  ]);
}

function applyUrlProperty(
  url: URL,
  propertyName: string,
  value: string
): boolean {
  switch (propertyName) {
    case "href":
      url.href = value;
      return true;
    case "protocol":
      url.protocol = value;
      return true;
    case "username":
      url.username = value;
      return true;
    case "password":
      url.password = value;
      return true;
    case "host":
      url.host = value;
      return true;
    case "hostname":
      url.hostname = value;
      return true;
    case "port":
      url.port = value;
      return true;
    case "pathname":
      url.pathname = value;
      return true;
    case "search":
      url.search = value;
      return true;
    case "hash":
      url.hash = value;
      return true;
    default:
      return false;
  }
}

function bindHostBridge(
  ctx: QuickJSContext,
  name: string,
  implementation: (...handles: QuickJSHandle[]) => QuickJSHandle | undefined
): void {
  const handle = ctx.newFunction(name, implementation);
  try {
    ctx.setProp(ctx.global, name, handle);
  } finally {
    handle.dispose();
  }
}

/**
 * Registers temporary Host Bridge functions for `URL`, `TextEncoder`,
 * `TextDecoder`, `atob`, `btoa`, `performance`, and `crypto`.
 * The guest prelude captures and deletes every `__glyphide_*__` binding before
 * user code runs.
 */
export function registerUtilityHostBridges(
  ctx: QuickJSContext,
  options: UtilityHostBridgeOptions
): void {
  bindHostBridge(ctx, "__glyphide_url_parse__", (serializedArgumentsHandle) => {
    try {
      const parsed: unknown = JSON.parse(
        ctx.getString(serializedArgumentsHandle)
      );
      if (!Array.isArray(parsed) || parsed.length < 1) {
        return ctx.null;
      }
      const rawUrl: unknown = parsed[0];
      if (typeof rawUrl !== "string") {
        return ctx.null;
      }
      const rawBase: unknown = parsed.length >= 2 ? parsed[1] : undefined;
      if (rawBase !== undefined && typeof rawBase !== "string") {
        return ctx.null;
      }
      const url =
        rawBase === undefined ? new URL(rawUrl) : new URL(rawUrl, rawBase);
      return ctx.newString(serializeUrlParts(url));
    } catch {
      return ctx.null;
    }
  });

  bindHostBridge(
    ctx,
    "__glyphide_url_update__",
    (serializedArgumentsHandle) => {
      try {
        const parsed: unknown = JSON.parse(
          ctx.getString(serializedArgumentsHandle)
        );
        if (!Array.isArray(parsed) || parsed.length !== 3) {
          return ctx.null;
        }
        const [href, propertyName, value]: unknown[] = parsed;
        if (
          typeof href !== "string" ||
          typeof propertyName !== "string" ||
          typeof value !== "string"
        ) {
          return ctx.null;
        }
        const url = new URL(href);
        if (!applyUrlProperty(url, propertyName, value)) {
          return ctx.null;
        }
        return ctx.newString(serializeUrlParts(url));
      } catch {
        return ctx.null;
      }
    }
  );

  bindHostBridge(ctx, "__glyphide_utf8_encode__", (inputHandle) => {
    if (!inputHandle || ctx.typeof(inputHandle) === "undefined") {
      return ctx.undefined;
    }
    const text = readBridgeText(ctx, inputHandle);
    const bytes = sharedTextEncoder.encode(text);
    if (bytes.byteLength === 0) {
      return ctx.undefined;
    }
    return ctx.newArrayBuffer(toExactArrayBuffer(bytes));
  });

  bindHostBridge(
    ctx,
    "__glyphide_utf8_encode_into__",
    (inputHandle, maxBytesHandle) => {
      const text = readBridgeText(ctx, inputHandle);
      const rawMaxBytes = ctx.getNumber(maxBytesHandle);
      const maxBytes =
        Number.isFinite(rawMaxBytes) && rawMaxBytes > 0
          ? Math.trunc(rawMaxBytes)
          : 0;
      const allocatedLength = Math.min(maxBytes, text.length * 3);
      const destination = new Uint8Array(allocatedLength);
      const { read, written } = sharedTextEncoder.encodeInto(text, destination);

      const resultHandle = ctx.newObject(ctx.null);
      const readHandle = ctx.newNumber(read);
      const writtenHandle = ctx.newNumber(written);
      try {
        ctx.setProp(resultHandle, "read", readHandle);
        ctx.setProp(resultHandle, "written", writtenHandle);
        if (written > 0) {
          const bufferHandle = ctx.newArrayBuffer(
            toExactArrayBuffer(destination.subarray(0, written))
          );
          try {
            ctx.setProp(resultHandle, "buffer", bufferHandle);
          } finally {
            bufferHandle.dispose();
          }
        }
        return resultHandle;
      } catch (error) {
        resultHandle.dispose();
        throw error;
      } finally {
        readHandle.dispose();
        writtenHandle.dispose();
      }
    }
  );

  bindHostBridge(
    ctx,
    "__glyphide_text_decoder_init__",
    (labelHandle, fatalHandle, ignoreBomHandle) => {
      const label = ctx.getString(labelHandle);
      const fatal = ctx.dump(fatalHandle) === true;
      const ignoreBOM = ctx.dump(ignoreBomHandle) === true;
      try {
        const decoder = new TextDecoder(label, { fatal, ignoreBOM });
        return ctx.newString(decoder.encoding);
      } catch {
        return ctx.null;
      }
    }
  );

  bindHostBridge(
    ctx,
    "__glyphide_text_decode__",
    (encodingHandle, fatalHandle, ignoreBomHandle, bufferHandle) => {
      if (!bufferHandle || ctx.typeof(bufferHandle) === "undefined") {
        return ctx.newString("");
      }
      const encoding = ctx.getString(encodingHandle);
      const fatal = ctx.dump(fatalHandle) === true;
      const ignoreBOM = ctx.dump(ignoreBomHandle) === true;
      const bytes = readGuestArrayBufferCopy(ctx, bufferHandle);
      try {
        const decoder =
          encoding === "utf-8" && !fatal && !ignoreBOM
            ? sharedTextDecoder
            : new TextDecoder(encoding, { fatal, ignoreBOM });
        const decoded = decoder.decode(bytes);
        if (decoded.includes("\0")) {
          return ctx.newArrayBuffer(stringToUtf16Buffer(decoded));
        }
        return ctx.newString(decoded);
      } catch {
        return ctx.null;
      }
    }
  );

  bindHostBridge(ctx, "__glyphide_btoa_bytes__", (bufferHandle) => {
    if (!bufferHandle || ctx.typeof(bufferHandle) === "undefined") {
      return ctx.newString("");
    }
    try {
      const bytes = readGuestArrayBufferCopy(ctx, bufferHandle);
      return ctx.newString(globalThis.btoa(codeUnitsToBinaryString(bytes)));
    } catch {
      return ctx.null;
    }
  });

  bindHostBridge(ctx, "__glyphide_atob_bytes__", (encodedHandle) => {
    try {
      const decoded = globalThis.atob(ctx.getString(encodedHandle));
      if (decoded.length === 0) {
        return ctx.undefined;
      }
      const bytes = new Uint8Array(decoded.length);
      for (let index = 0; index < decoded.length; index += 1) {
        bytes[index] = decoded.charCodeAt(index);
      }
      return ctx.newArrayBuffer(bytes.buffer);
    } catch {
      return ctx.null;
    }
  });

  bindHostBridge(ctx, "__glyphide_performance_now__", () =>
    ctx.newNumber(options.getContextElapsedMs())
  );

  bindHostBridge(ctx, "__glyphide_crypto_random_uuid__", () =>
    ctx.newString(globalThis.crypto.randomUUID())
  );

  bindHostBridge(
    ctx,
    "__glyphide_crypto_random_bytes__",
    (byteLengthHandle) => {
      const byteLength = ctx.getNumber(byteLengthHandle);
      if (
        !Number.isInteger(byteLength) ||
        byteLength <= 0 ||
        byteLength > MAX_CRYPTO_RANDOM_BYTES
      ) {
        return ctx.null;
      }
      const bytes = new Uint8Array(byteLength);
      globalThis.crypto.getRandomValues(bytes);
      return ctx.newArrayBuffer(bytes.buffer);
    }
  );
}
