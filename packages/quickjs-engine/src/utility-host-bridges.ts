import type { JSValueHandle, QuickJS } from "quickjs-wasi";

const MAX_CRYPTO_RANDOM_BYTES = 65_536;
const BINARY_STRING_CHUNK_SIZE = 8192;
const DATA_PROPERTY_DESCRIPTOR = {
  configurable: true,
  enumerable: true,
  writable: true,
} as const;

const sharedTextEncoder = new TextEncoder();
const sharedTextDecoder = new TextDecoder("utf-8");

interface UtilityHostBridgeOptions {
  /** Creates a guest null-prototype object via the captured prelude intrinsic. */
  createNullObject: () => JSValueHandle;
  /** Releases ephemeral handles returned from prior host callbacks. */
  flushEphemeralHostReturns: () => void;
  /** Schedules a newly allocated host-callback return handle for deferred disposal. */
  trackHostReturn: (handle: JSValueHandle) => JSValueHandle;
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
 * Copies bytes out of a guest QuickJS `ArrayBuffer`, TypedArray, or `DataView` handle.
 */
export function readGuestArrayBufferCopy(
  handle: JSValueHandle
): Uint8Array<ArrayBuffer> {
  return new Uint8Array(handle.toArrayBuffer());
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

function readBridgeText(handle: JSValueHandle): string {
  if (handle.isString) {
    return handle.toString();
  }
  if (handle.isUndefined) {
    return "";
  }
  return utf16BufferToString(readGuestArrayBufferCopy(handle));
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
  vm: QuickJS,
  name: string,
  options: UtilityHostBridgeOptions,
  implementation: (...handles: JSValueHandle[]) => JSValueHandle
): void {
  const handle = vm.newFunction(name, (...handles) => {
    options.flushEphemeralHostReturns();
    return implementation(...handles);
  });
  try {
    vm.setProp(vm.global, name, handle);
  } finally {
    handle.dispose();
  }
}

/**
 * Registers temporary Host Bridge functions for `URL`, `TextEncoder`,
 * `TextDecoder`, and `crypto`.
 * The guest prelude captures and deletes every `__glyphide_*__` binding before
 * user code runs.
 */
export function registerUtilityHostBridges(
  vm: QuickJS,
  options: UtilityHostBridgeOptions
): void {
  bindHostBridge(
    vm,
    "__glyphide_url_parse__",
    options,
    (serializedArgumentsHandle) => {
      if (!serializedArgumentsHandle) {
        return vm.null;
      }
      try {
        const parsed: unknown = JSON.parse(
          serializedArgumentsHandle.toString()
        );
        if (!Array.isArray(parsed) || parsed.length < 1) {
          return vm.null;
        }
        const rawUrl: unknown = parsed[0];
        if (typeof rawUrl !== "string") {
          return vm.null;
        }
        const rawBase: unknown = parsed.length >= 2 ? parsed[1] : undefined;
        if (rawBase !== undefined && typeof rawBase !== "string") {
          return vm.null;
        }
        const url =
          rawBase === undefined ? new URL(rawUrl) : new URL(rawUrl, rawBase);
        return options.trackHostReturn(vm.newString(serializeUrlParts(url)));
      } catch {
        return vm.null;
      }
    }
  );

  bindHostBridge(
    vm,
    "__glyphide_url_update__",
    options,
    (serializedArgumentsHandle) => {
      if (!serializedArgumentsHandle) {
        return vm.null;
      }
      try {
        const parsed: unknown = JSON.parse(
          serializedArgumentsHandle.toString()
        );
        if (!Array.isArray(parsed) || parsed.length !== 3) {
          return vm.null;
        }
        const [href, propertyName, value]: unknown[] = parsed;
        if (
          typeof href !== "string" ||
          typeof propertyName !== "string" ||
          typeof value !== "string"
        ) {
          return vm.null;
        }
        const url = new URL(href);
        if (!applyUrlProperty(url, propertyName, value)) {
          return vm.null;
        }
        return options.trackHostReturn(vm.newString(serializeUrlParts(url)));
      } catch {
        return vm.null;
      }
    }
  );

  bindHostBridge(vm, "__glyphide_utf8_encode__", options, (inputHandle) => {
    if (!inputHandle || inputHandle.isUndefined) {
      return vm.undefined;
    }
    const text = readBridgeText(inputHandle);
    const bytes = sharedTextEncoder.encode(text);
    if (bytes.byteLength === 0) {
      return vm.undefined;
    }
    return options.trackHostReturn(
      vm.newArrayBuffer(toExactArrayBuffer(bytes))
    );
  });

  bindHostBridge(
    vm,
    "__glyphide_utf8_encode_into__",
    options,
    (inputHandle, maxBytesHandle) => {
      const text = inputHandle ? readBridgeText(inputHandle) : "";
      const rawMaxBytes = maxBytesHandle ? maxBytesHandle.toNumber() : 0;
      const maxBytes =
        Number.isFinite(rawMaxBytes) && rawMaxBytes > 0
          ? Math.trunc(rawMaxBytes)
          : 0;
      const allocatedLength = Math.min(maxBytes, text.length * 3);
      const destination = new Uint8Array(allocatedLength);
      const { read, written } = sharedTextEncoder.encodeInto(text, destination);

      const resultHandle = options.createNullObject();
      const readHandle = vm.newNumber(read);
      const writtenHandle = vm.newNumber(written);
      try {
        vm.defineProp(
          resultHandle,
          "read",
          readHandle,
          DATA_PROPERTY_DESCRIPTOR
        );
        vm.defineProp(
          resultHandle,
          "written",
          writtenHandle,
          DATA_PROPERTY_DESCRIPTOR
        );
        if (written > 0) {
          const bufferHandle = vm.newArrayBuffer(
            toExactArrayBuffer(destination.subarray(0, written))
          );
          try {
            vm.defineProp(
              resultHandle,
              "buffer",
              bufferHandle,
              DATA_PROPERTY_DESCRIPTOR
            );
          } finally {
            bufferHandle.dispose();
          }
        }
        return options.trackHostReturn(resultHandle);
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
    vm,
    "__glyphide_text_decoder_init__",
    options,
    (labelHandle, fatalHandle, ignoreBomHandle) => {
      const label = labelHandle ? labelHandle.toString() : "";
      const fatal = fatalHandle?.toBoolean() === true;
      const ignoreBOM = ignoreBomHandle?.toBoolean() === true;
      try {
        const decoder = new TextDecoder(label, { fatal, ignoreBOM });
        return options.trackHostReturn(vm.newString(decoder.encoding));
      } catch {
        return vm.null;
      }
    }
  );

  bindHostBridge(
    vm,
    "__glyphide_text_decode__",
    options,
    (encodingHandle, fatalHandle, ignoreBomHandle, bufferHandle) => {
      if (!bufferHandle || bufferHandle.isUndefined) {
        return options.trackHostReturn(vm.newString(""));
      }
      const encoding = encodingHandle ? encodingHandle.toString() : "utf-8";
      const fatal = fatalHandle?.toBoolean() === true;
      const ignoreBOM = ignoreBomHandle?.toBoolean() === true;
      const bytes = readGuestArrayBufferCopy(bufferHandle);
      try {
        const decoder =
          encoding === "utf-8" && !fatal && !ignoreBOM
            ? sharedTextDecoder
            : new TextDecoder(encoding, { fatal, ignoreBOM });
        const decoded = decoder.decode(bytes);
        if (decoded.includes("\0")) {
          return options.trackHostReturn(
            vm.newArrayBuffer(stringToUtf16Buffer(decoded))
          );
        }
        return options.trackHostReturn(vm.newString(decoded));
      } catch {
        return vm.null;
      }
    }
  );

  bindHostBridge(vm, "__glyphide_crypto_random_uuid__", options, () =>
    options.trackHostReturn(vm.newString(globalThis.crypto.randomUUID()))
  );

  bindHostBridge(
    vm,
    "__glyphide_crypto_random_bytes__",
    options,
    (byteLengthHandle) => {
      const byteLength = byteLengthHandle ? byteLengthHandle.toNumber() : 0;
      if (
        !Number.isInteger(byteLength) ||
        byteLength <= 0 ||
        byteLength > MAX_CRYPTO_RANDOM_BYTES
      ) {
        return vm.null;
      }
      const bytes = new Uint8Array(byteLength);
      globalThis.crypto.getRandomValues(bytes);
      return options.trackHostReturn(vm.newArrayBuffer(bytes.buffer));
    }
  );
}
