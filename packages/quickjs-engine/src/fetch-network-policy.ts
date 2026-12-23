const POLICY_ERROR_PREFIX = "Blocked by fetch network policy:";

const BLOCKED_REQUEST_HEADERS = new Set([
  "authorization",
  "cookie",
  "proxy-authorization",
]);

const BLOCKED_RESPONSE_HEADERS = new Set(["set-cookie", "set-cookie2"]);

const BLOCKED_HOSTNAME_SUFFIXES = [".localhost", ".local", ".internal"];

const IPV4_REGEX =
  /^(?<o1>\d{1,3})\.(?<o2>\d{1,3})\.(?<o3>\d{1,3})\.(?<o4>\d{1,3})$/u;
const DIGITS_ONLY_REGEX = /^\d+$/u;
const TRAILING_DOTS_REGEX = /\.+$/u;
const IPV6_HEX_GROUP_REGEX = /^[0-9a-f]{1,4}$/u;

const sharedTextEncoder = new TextEncoder();

export interface FetchPolicyOptions {
  allowPrivateNetwork: boolean;
}

/**
 * Error thrown when a `fetch` request or response violates the default
 * network policy. Subclasses `TypeError` to match Fetch error semantics.
 */
export class FetchPolicyError extends TypeError {
  constructor(detail: string, options?: ErrorOptions) {
    super(`${POLICY_ERROR_PREFIX} ${detail}`, options);
    this.name = "FetchPolicyError";
  }
}

function parseIpv4Octets(
  hostname: string
): [number, number, number, number] | null {
  const match = IPV4_REGEX.exec(hostname);
  if (!match?.groups) {
    return null;
  }
  const octets = [
    Number.parseInt(match.groups.o1, 10),
    Number.parseInt(match.groups.o2, 10),
    Number.parseInt(match.groups.o3, 10),
    Number.parseInt(match.groups.o4, 10),
  ];
  if (octets.some((octet) => octet < 0 || octet > 255)) {
    return null;
  }
  return octets as [number, number, number, number];
}

function isBlockedIpv4Octets(
  octets: [number, number, number, number]
): boolean {
  const [first, second] = octets;
  if (first === 0 || first === 10 || first === 127) {
    return true;
  }
  if (first === 100 && second >= 64 && second <= 127) {
    return true;
  }
  if (first === 169 && second === 254) {
    return true;
  }
  if (first === 172 && second >= 16 && second <= 31) {
    return true;
  }
  if (first === 192 && second === 168) {
    return true;
  }
  if (first >= 224) {
    return true;
  }
  return false;
}

function parseIpv6SegmentList(segment: string): number[] | null {
  if (segment.length === 0) {
    return [];
  }
  const parts = segment.split(":");
  const groups: number[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (part.includes(".")) {
      if (index !== parts.length - 1) {
        return null;
      }
      const ipv4 = parseIpv4Octets(part);
      if (!ipv4) {
        return null;
      }
      groups.push(ipv4[0] * 256 + ipv4[1], ipv4[2] * 256 + ipv4[3]);
      continue;
    }
    if (!IPV6_HEX_GROUP_REGEX.test(part)) {
      return null;
    }
    groups.push(Number.parseInt(part, 16));
  }
  return groups;
}

function parseIpv6Groups(address: string): number[] | null {
  if (address.includes("%")) {
    return null;
  }
  const doubleColonParts = address.split("::");
  if (doubleColonParts.length > 2) {
    return null;
  }

  if (doubleColonParts.length === 1) {
    const groups = parseIpv6SegmentList(doubleColonParts[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const head = parseIpv6SegmentList(doubleColonParts[0]);
  const tail = parseIpv6SegmentList(doubleColonParts[1]);
  if (!(head && tail)) {
    return null;
  }
  const zeroCount = 8 - head.length - tail.length;
  if (zeroCount < 1) {
    return null;
  }
  return [...head, ...new Array<number>(zeroCount).fill(0), ...tail];
}

function extractTrailingIpv4Octets(
  highGroup: number,
  lowGroup: number
): [number, number, number, number] {
  return [
    Math.floor(highGroup / 256),
    highGroup % 256,
    Math.floor(lowGroup / 256),
    lowGroup % 256,
  ];
}

function isBlockedIpv6Literal(hostname: string): boolean {
  const unbracketed = hostname.slice(1, -1);
  if (unbracketed.includes("%")) {
    return true;
  }
  const groups = parseIpv6Groups(unbracketed);
  if (!groups) {
    return true;
  }

  const isUnspecified = groups.every((group) => group === 0);
  if (isUnspecified) {
    return true;
  }

  const isPrefixZero =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0;

  if (isPrefixZero && groups[5] === 0 && groups[6] === 0 && groups[7] === 1) {
    return true;
  }

  const [firstGroup] = groups;
  if (firstGroup >= 0xfe_80 && firstGroup <= 0xfe_bf) {
    return true;
  }
  if (firstGroup >= 0xfc_00 && firstGroup <= 0xfd_ff) {
    return true;
  }
  if (firstGroup >= 0xff_00 && firstGroup <= 0xff_ff) {
    return true;
  }

  // Block all IPv4-mapped IPv6 addresses (dotted-decimal or canonical hex) because
  // they wrap IPv4 literals and are commonly used for SSRF filter bypasses.
  if (isPrefixZero && groups[5] === 0xff_ff) {
    return true;
  }

  // Block IPv4-compatible addresses targeting non-public IPv4 space.
  if (isPrefixZero && groups[5] === 0) {
    return isBlockedIpv4Octets(extractTrailingIpv4Octets(groups[6], groups[7]));
  }

  // Block NAT64 well-known prefix (64:ff9b::/96) targeting non-public IPv4 space.
  if (
    groups[0] === 0x00_64 &&
    groups[1] === 0xff_9b &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0
  ) {
    return isBlockedIpv4Octets(extractTrailingIpv4Octets(groups[6], groups[7]));
  }

  return false;
}

function isBlockedHostname(normalizedHostname: string): boolean {
  if (normalizedHostname === "localhost") {
    return true;
  }
  return BLOCKED_HOSTNAME_SUFFIXES.some((suffix) =>
    normalizedHostname.endsWith(suffix)
  );
}

/**
 * Validates that a request URL obeys the QuickJS `fetch` network policy.
 * Always enforces `http:` / `https:` schemes and rejects embedded credentials,
 * even when `allowPrivateNetwork` is `true`.
 */
export function assertFetchUrlAllowed(
  rawUrl: string,
  options: FetchPolicyOptions
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch (error) {
    throw new FetchPolicyError("invalid URL.", { cause: error });
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new FetchPolicyError(`protocol '${parsed.protocol}' is not allowed.`);
  }

  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new FetchPolicyError("embedded URL credentials are not allowed.");
  }

  const normalizedHostname = parsed.hostname
    .toLowerCase()
    .replace(TRAILING_DOTS_REGEX, "");

  if (normalizedHostname.length === 0) {
    throw new FetchPolicyError("empty hostname is not allowed.");
  }

  if (options.allowPrivateNetwork) {
    return parsed;
  }

  if (isBlockedHostname(normalizedHostname)) {
    throw new FetchPolicyError(`host '${normalizedHostname}' is not allowed.`);
  }

  if (normalizedHostname.startsWith("[") && normalizedHostname.endsWith("]")) {
    if (isBlockedIpv6Literal(normalizedHostname)) {
      throw new FetchPolicyError(
        `IPv6 address '${normalizedHostname}' is not allowed.`
      );
    }
    return parsed;
  }

  const ipv4Octets = parseIpv4Octets(normalizedHostname);
  if (ipv4Octets && isBlockedIpv4Octets(ipv4Octets)) {
    throw new FetchPolicyError(
      `IPv4 address '${normalizedHostname}' is not allowed.`
    );
  }

  return parsed;
}

/**
 * Validates a final redirected `Response.url` when non-empty.
 */
export function assertFetchResponseUrlAllowed(
  responseUrl: string | undefined,
  options: FetchPolicyOptions
): void {
  if (typeof responseUrl === "string" && responseUrl.length > 0) {
    assertFetchUrlAllowed(responseUrl, options);
  }
}

/**
 * Removes sensitive credentials headers from outgoing `fetch` requests.
 */
export function sanitizeRequestHeaders(
  entries: readonly [string, string][]
): [string, string][] {
  return entries.filter(
    ([name]) => !BLOCKED_REQUEST_HEADERS.has(name.toLowerCase())
  );
}

/**
 * Removes cookie-setting headers from exposed `fetch` responses.
 */
export function sanitizeResponseHeaders(
  headers: Headers | undefined
): [string, string][] {
  if (!headers) {
    return [];
  }
  const sanitized: [string, string][] = [];
  if (typeof headers.forEach === "function") {
    headers.forEach((value, name) => {
      if (!BLOCKED_RESPONSE_HEADERS.has(name.toLowerCase())) {
        sanitized.push([name, value]);
      }
    });
    return sanitized;
  }
  for (const [name, value] of headers) {
    if (!BLOCKED_RESPONSE_HEADERS.has(name.toLowerCase())) {
      sanitized.push([name, value]);
    }
  }
  return sanitized;
}

function createSizeLimitError(maxBytes: number): FetchPolicyError {
  return new FetchPolicyError(
    `response size exceeds maximum limit of ${maxBytes} bytes.`
  );
}

function concatUint8Chunks(
  chunks: Uint8Array[],
  totalBytes: number
): Uint8Array {
  if (chunks.length === 0) {
    return new Uint8Array(0);
  }
  if (chunks.length === 1) {
    return chunks[0];
  }
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function cancelStreamSafely(
  body: ReadableStream<Uint8Array> | null | undefined
): void {
  if (body && typeof body.cancel === "function") {
    body.cancel().catch(() => {
      /* ignore cancel errors after abort */
    });
  }
}

function assertContentLengthAllowed(
  response: Response,
  maxBytes: number,
  controller: AbortController
): void {
  const rawContentLength = response.headers?.get?.("content-length");
  if (
    typeof rawContentLength !== "string" ||
    !DIGITS_ONLY_REGEX.test(rawContentLength.trim())
  ) {
    return;
  }
  if (Number(rawContentLength.trim()) > maxBytes) {
    cancelStreamSafely(response.body);
    const sizeError = createSizeLimitError(maxBytes);
    controller.abort(sizeError);
    throw sizeError;
  }
}

async function readStreamChunks(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
  controller: AbortController
): Promise<Uint8Array> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      // biome-ignore lint/performance/noAwaitInLoops: Sequential stream chunk reading prevents retaining recursive promise frames.
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        reader.cancel().catch(() => {
          /* ignore cancel errors after abort */
        });
        const sizeError = createSizeLimitError(maxBytes);
        controller.abort(sizeError);
        throw sizeError;
      }
      chunks.push(value);
    }
    return concatUint8Chunks(chunks, totalBytes);
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* ignore lock release errors on canceled streams */
    }
  }
}

async function readFallbackResponseBody(
  response: Response,
  maxBytes: number,
  controller: AbortController
): Promise<Uint8Array> {
  // Fallback for lightweight mock responses in unit tests that omit `response.body`.
  if (typeof response.arrayBuffer === "function") {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      const sizeError = createSizeLimitError(maxBytes);
      controller.abort(sizeError);
      throw sizeError;
    }
    return new Uint8Array(buffer);
  }

  if (typeof response.text === "function") {
    const bytes = sharedTextEncoder.encode(await response.text());
    if (bytes.byteLength > maxBytes) {
      const sizeError = createSizeLimitError(maxBytes);
      controller.abort(sizeError);
      throw sizeError;
    }
    return bytes;
  }

  return new Uint8Array(0);
}

/**
 * Reads a response body while enforcing `maxBytes`. Checks `Content-Length`
 * first and aborts the stream and controller immediately on overflow.
 */
export async function readBoundedResponseBody(
  response: Response,
  maxBytes: number,
  controller: AbortController
): Promise<Uint8Array> {
  assertContentLengthAllowed(response, maxBytes, controller);
  if (response.body && typeof response.body.getReader === "function") {
    return await readStreamChunks(response.body, maxBytes, controller);
  }
  return await readFallbackResponseBody(response, maxBytes, controller);
}
