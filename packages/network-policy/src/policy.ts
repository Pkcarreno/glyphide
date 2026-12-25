const POLICY_ERROR_PREFIX = "Blocked by fetch network policy:";

const BLOCKED_REQUEST_HEADERS = new Set([
  "authorization",
  "cookie",
  "proxy-authorization",
]);

const BLOCKED_RESPONSE_HEADERS = new Set(["set-cookie", "set-cookie2"]);

const BLOCKED_HOSTNAME_SUFFIXES = [".localhost", ".local", ".internal"];

const IPV4_REGEX =
  /^(?<octet1>\d{1,3})\.(?<octet2>\d{1,3})\.(?<octet3>\d{1,3})\.(?<octet4>\d{1,3})$/u;
const DIGITS_ONLY_REGEX = /^\d+$/u;
const TRAILING_DOTS_REGEX = /\.+$/u;
const IPV6_HEX_GROUP_REGEX = /^[0-9a-f]{1,4}$/u;

const sharedTextEncoder = new TextEncoder();

/** Header name and value tuple. @public */
export type HeaderPair = [name: string, value: string];

/** Policy toggles for outbound HTTP validation. @public */
export interface FetchPolicyOptions {
  allowPrivateNetwork: boolean;
}

/**
 * Error thrown when an outbound HTTP request or response violates the network
 * policy. Subclasses `TypeError` to match Fetch error semantics.
 * @public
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
    Number.parseInt(match.groups.octet1, 10),
    Number.parseInt(match.groups.octet2, 10),
    Number.parseInt(match.groups.octet3, 10),
    Number.parseInt(match.groups.octet4, 10),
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

  // Check embedded IPv4 prefixes so attackers cannot tunnel to private IPv4 hosts over IPv6.
  if (isPrefixZero && groups[5] === 0) {
    return isBlockedIpv4Octets(extractTrailingIpv4Octets(groups[6], groups[7]));
  }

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
 * Checks that a request URL obeys the outbound HTTP network policy.
 * Always enforces `http:` and `https:` schemes and rejects embedded credentials,
 * even when `allowPrivateNetwork` is `true`.
 * @public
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
 * Checks a final redirected response URL when non-empty.
 * @public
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
 * Removes sensitive credential headers from outgoing HTTP requests.
 * @public
 */
export function sanitizeRequestHeaders(
  entries: readonly HeaderPair[]
): HeaderPair[] {
  return entries.filter(
    ([name]) => !BLOCKED_REQUEST_HEADERS.has(name.toLowerCase())
  );
}

function isHeaderPairList(
  headers: Headers | readonly HeaderPair[]
): headers is readonly HeaderPair[] {
  return Array.isArray(headers);
}

/**
 * Removes cookie-setting headers from exposed HTTP responses.
 * @public
 */
export function sanitizeResponseHeaders(
  headers: Headers | readonly HeaderPair[] | undefined
): HeaderPair[] {
  if (!headers) {
    return [];
  }
  if (isHeaderPairList(headers)) {
    return headers.filter(
      ([name]) => !BLOCKED_RESPONSE_HEADERS.has(name.toLowerCase())
    );
  }
  const sanitized: HeaderPair[] = [];
  const pushIfAllowed = (value: string, name: string) => {
    if (!BLOCKED_RESPONSE_HEADERS.has(name.toLowerCase())) {
      sanitized.push([name, value]);
    }
  };
  if (typeof headers.forEach === "function") {
    headers.forEach(pushIfAllowed);
    return sanitized;
  }
  for (const [name, value] of headers) {
    pushIfAllowed(value, name);
  }
  return sanitized;
}

function createResponseSizeLimitError(maxBytes: number): FetchPolicyError {
  return new FetchPolicyError(
    `response size exceeds maximum limit of ${maxBytes} bytes.`
  );
}

/**
 * Rejects a response body whose byte length exceeds `maxBytes`.
 * @public
 */
export function assertByteLengthAllowed(
  byteLength: number,
  maxBytes: number
): void {
  if (byteLength > maxBytes) {
    throw createResponseSizeLimitError(maxBytes);
  }
}

/**
 * Checks a raw `Content-Length` header value against `maxBytes`.
 * Ignores missing or non-numeric values so body-length checks stay authoritative.
 * @public
 */
export function assertContentLengthAllowed(
  rawContentLength: string | null | undefined,
  maxBytes: number
): void {
  if (typeof rawContentLength !== "string") {
    return;
  }
  const trimmed = rawContentLength.trim();
  if (!DIGITS_ONLY_REGEX.test(trimmed)) {
    return;
  }
  assertByteLengthAllowed(Number(trimmed), maxBytes);
}

function abortWithSizeLimitError(
  controller: AbortController,
  maxBytes: number
): never {
  const sizeError = createResponseSizeLimitError(maxBytes);
  controller.abort(sizeError);
  throw sizeError;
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

/**
 * Cancels a response stream when present and ignores post-abort cancel errors.
 * @public
 */
export function cancelStreamSafely(
  body: ReadableStream<Uint8Array> | null | undefined
): void {
  if (body && typeof body.cancel === "function") {
    body.cancel().catch(() => {
      /* ignore cancel errors after abort */
    });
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
        abortWithSizeLimitError(controller, maxBytes);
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
      abortWithSizeLimitError(controller, maxBytes);
    }
    return new Uint8Array(buffer);
  }

  if (typeof response.text === "function") {
    const bytes = sharedTextEncoder.encode(await response.text());
    if (bytes.byteLength > maxBytes) {
      abortWithSizeLimitError(controller, maxBytes);
    }
    return bytes;
  }

  return new Uint8Array(0);
}

/**
 * Reads a response body while enforcing `maxBytes`. Checks `Content-Length`
 * first and aborts the stream and controller immediately on overflow.
 * @public
 */
export async function readBoundedResponseBody(
  response: Response,
  maxBytes: number,
  controller: AbortController
): Promise<Uint8Array> {
  try {
    assertContentLengthAllowed(
      response.headers?.get?.("content-length"),
      maxBytes
    );
  } catch (error) {
    cancelStreamSafely(response.body);
    controller.abort(error);
    throw error;
  }
  if (response.body && typeof response.body.getReader === "function") {
    return await readStreamChunks(response.body, maxBytes, controller);
  }
  return await readFallbackResponseBody(response, maxBytes, controller);
}
