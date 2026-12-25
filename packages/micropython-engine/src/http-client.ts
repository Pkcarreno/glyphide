import { DEFAULT_MAX_FETCH_RESPONSE_BYTES } from "@glyphide/network-policy/constants";
import type {
  FetchPolicyOptions,
  HeaderPair,
} from "@glyphide/network-policy/policy";
import {
  assertByteLengthAllowed,
  assertContentLengthAllowed,
  assertFetchResponseUrlAllowed,
  assertFetchUrlAllowed,
  FetchPolicyError,
  sanitizeRequestHeaders,
  sanitizeResponseHeaders,
} from "@glyphide/network-policy/policy";
import type { MicroPythonInstance } from "@micropython/micropython-webassembly-pyscript/micropython.mjs";

/** Policy and timeout options for the MicroPython HTTP Host Bridge. */
export interface HttpClientOptions {
  allowPrivateNetwork?: boolean;
  maxFetchResponseBytes?: number;
  timeoutMs?: number;
}

interface ResolvedHttpClientOptions {
  allowPrivateNetwork: boolean;
  maxFetchResponseBytes: number;
  timeoutMs: number;
}

interface SyncFetchRequest {
  body?: string;
  headers?: unknown;
  method: string;
  timeout?: unknown;
  url: string;
}

interface SyncFetchResponse {
  error?: string;
  headers: Record<string, string>;
  status: number;
  statusText: string;
  text: string;
}

const BRIDGE_GLOBAL_KEY = "__micropython_fetch_sync";
const DEFAULT_HTTP_TIMEOUT_MS = 30_000;
const MAX_XHR_TIMEOUT_MS = 2_147_483_647;
const NEWLINE_REGEX = /[\r\n]+/u;
const sharedTextEncoder = new TextEncoder();

const PYTHON_HTTP_BRIDGE_SCRIPT = `
def _install_http_client():
    import sys
    import json as _json
    import js as _js

    _fetch_sync = _js.__micropython_fetch_sync
    del _js

    class Response:
        def __init__(self, raw):
            self.status_code = raw["status"]
            self.reason = raw["statusText"]
            self.headers = raw.get("headers", {})
            self.text = raw.get("text", "")
            self.content = self.text.encode("utf-8")

        def json(self):
            return _json.loads(self.text)

        def close(self):
            pass

    class RequestException(Exception):
        pass

    def request(
        method,
        url,
        data=None,
        json=None,
        headers=None,
        stream=None,
        auth=None,
        timeout=None,
    ):
        req_headers = dict(headers) if headers is not None else {}

        if json is not None:
            data = _json.dumps(json)
            req_headers["Content-Type"] = "application/json"

        req_dict = {
            "method": method.upper(),
            "url": url,
            "headers": req_headers,
        }

        if data is not None:
            req_dict["body"] = data if isinstance(data, str) else str(data)

        if timeout is not None:
            req_dict["timeout"] = timeout

        req_str = _json.dumps(req_dict)
        raw_res_str = _fetch_sync(req_str)
        raw_res = _json.loads(raw_res_str)

        if "error" in raw_res and raw_res["error"]:
            raise RequestException(f"Network request failed: {raw_res['error']}")

        return Response(raw_res)

    def get(url, **kwargs):
        return request("GET", url, **kwargs)

    def post(url, **kwargs):
        return request("POST", url, **kwargs)

    def put(url, **kwargs):
        return request("PUT", url, **kwargs)

    def patch(url, **kwargs):
        return request("PATCH", url, **kwargs)

    def delete(url, **kwargs):
        return request("DELETE", url, **kwargs)

    def head(url, **kwargs):
        return request("HEAD", url, **kwargs)

    class _Module:
        pass

    requests_mod = _Module()
    requests_mod.get = get
    requests_mod.post = post
    requests_mod.put = put
    requests_mod.patch = patch
    requests_mod.delete = delete
    requests_mod.head = head
    requests_mod.request = request
    requests_mod.Response = Response
    requests_mod.RequestException = RequestException

    sys.modules["requests"] = requests_mod
    sys.modules["urequests"] = requests_mod

    urllib_request_mod = _Module()

    class HTTPResponse:
        def __init__(self, text):
            self._text = text

        def read(self):
            return self._text.encode("utf-8")

    class Request:
        def __init__(self, url, data=None, headers=None):
            self.full_url = url
            self.data = data
            self.headers = headers or {}
            self.method = "POST" if data else "GET"

    def urlopen(url, data=None, timeout=None):
        if isinstance(url, Request):
            req_obj = url
            res = request(
                req_obj.method,
                req_obj.full_url,
                data=req_obj.data,
                headers=req_obj.headers,
                timeout=timeout,
            )
        else:
            res = request("POST" if data else "GET", url, data=data, timeout=timeout)

        return HTTPResponse(res.text)

    urllib_request_mod.urlopen = urlopen
    urllib_request_mod.Request = Request

    if "urllib" not in sys.modules:
        urllib_mod = _Module()
        sys.modules["urllib"] = urllib_mod
    sys.modules["urllib"].request = urllib_request_mod
    sys.modules["urllib.request"] = urllib_request_mod

_install_http_client()
del _install_http_client
`;

function parseSyncFetchRequest(requestJson: string): SyncFetchRequest {
  const parsed: unknown = JSON.parse(requestJson);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new FetchPolicyError("invalid URL.");
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.url !== "string") {
    throw new FetchPolicyError("invalid URL.");
  }
  const rawMethod =
    typeof record.method === "string" ? record.method.trim().toUpperCase() : "";
  const body = typeof record.body === "string" ? record.body : undefined;
  return {
    body,
    headers: record.headers,
    method: rawMethod.length > 0 ? rawMethod : "GET",
    timeout: record.timeout,
    url: record.url,
  };
}

function extractRequestHeaders(rawHeaders: unknown): HeaderPair[] {
  if (
    !rawHeaders ||
    typeof rawHeaders !== "object" ||
    Array.isArray(rawHeaders)
  ) {
    return [];
  }
  const pairs: HeaderPair[] = [];
  for (const [key, value] of Object.entries(
    rawHeaders as Record<string, unknown>
  )) {
    if (value !== undefined && value !== null) {
      pairs.push([key, String(value)]);
    }
  }
  return pairs;
}

function resolveRequestTimeoutMs(
  requestedTimeoutSeconds: unknown,
  adapterTimeoutMs: number
): number {
  // Cap to signed 32-bit max so WebIDL unsigned long XHR.timeout never wraps to 0.
  const maxTimeoutMs = Math.min(
    MAX_XHR_TIMEOUT_MS,
    Math.max(1, Math.floor(adapterTimeoutMs))
  );
  if (
    typeof requestedTimeoutSeconds !== "number" ||
    !Number.isFinite(requestedTimeoutSeconds) ||
    requestedTimeoutSeconds <= 0
  ) {
    return maxTimeoutMs;
  }
  const requestedMs = Math.ceil(requestedTimeoutSeconds * 1000);
  return Math.min(Math.max(1, requestedMs), maxTimeoutMs);
}

function parseResponseHeaders(rawHeaders: string): HeaderPair[] {
  if (!rawHeaders) {
    return [];
  }
  const pairs: HeaderPair[] = [];
  for (const line of rawHeaders.split(NEWLINE_REGEX)) {
    const colonIndex = line.indexOf(":");
    if (colonIndex <= 0) {
      continue;
    }
    const name = line.slice(0, colonIndex).trim();
    const value = line.slice(colonIndex + 1).trim();
    if (name.length > 0) {
      pairs.push([name, value]);
    }
  }
  return pairs;
}

function findHeaderValue(
  headers: readonly HeaderPair[],
  targetLowerName: string
): string | undefined {
  for (const [name, value] of headers) {
    if (name.toLowerCase() === targetLowerName) {
      return value;
    }
  }
  return undefined;
}

function buildResponseHeadersRecord(
  headers: readonly HeaderPair[]
): Record<string, string> {
  const record = Object.create(null) as Record<string, string>;
  for (const [name, value] of headers) {
    record[name.toLowerCase()] = value;
  }
  return record;
}

function assertResponseTextByteLengthAllowed(
  responseText: string,
  maxBytes: number
): void {
  // Every UTF-16 code unit encodes to at least one UTF-8 byte, so length alone
  // catches gross overflows before allocating a UTF-8 buffer.
  assertByteLengthAllowed(responseText.length, maxBytes);
  const utf8ByteLength = sharedTextEncoder.encode(responseText).byteLength;
  assertByteLengthAllowed(utf8ByteLength, maxBytes);
}

function executeSyncHttpRequest(
  requestJson: string,
  options: ResolvedHttpClientOptions
): string {
  try {
    const request = parseSyncFetchRequest(requestJson);
    const policyOptions: FetchPolicyOptions = {
      allowPrivateNetwork: options.allowPrivateNetwork,
    };
    const validatedUrl = assertFetchUrlAllowed(request.url, policyOptions);
    const sanitizedRequestHeaders = sanitizeRequestHeaders(
      extractRequestHeaders(request.headers)
    );

    const XhrConstructor = globalThis.XMLHttpRequest;
    if (typeof XhrConstructor !== "function") {
      throw new Error("XMLHttpRequest is not available.");
    }

    const xhr = new XhrConstructor();
    xhr.open(request.method, validatedUrl.href, false);
    xhr.withCredentials = false;
    xhr.timeout = resolveRequestTimeoutMs(request.timeout, options.timeoutMs);

    for (const [key, value] of sanitizedRequestHeaders) {
      xhr.setRequestHeader(key, value);
    }

    xhr.send(request.body ?? null);

    assertFetchResponseUrlAllowed(xhr.responseURL, policyOptions);

    const rawResponseHeaders = parseResponseHeaders(
      typeof xhr.getAllResponseHeaders === "function"
        ? xhr.getAllResponseHeaders()
        : ""
    );
    const contentLength =
      findHeaderValue(rawResponseHeaders, "content-length") ??
      (typeof xhr.getResponseHeader === "function"
        ? xhr.getResponseHeader("content-length")
        : null);
    assertContentLengthAllowed(contentLength, options.maxFetchResponseBytes);

    const responseText =
      typeof xhr.responseText === "string" ? xhr.responseText : "";
    assertResponseTextByteLengthAllowed(
      responseText,
      options.maxFetchResponseBytes
    );

    const sanitizedResponseHeaders =
      sanitizeResponseHeaders(rawResponseHeaders);

    const response: SyncFetchResponse = {
      headers: buildResponseHeadersRecord(sanitizedResponseHeaders),
      status: xhr.status,
      statusText: xhr.statusText,
      text: responseText,
    };
    return JSON.stringify(response);
  } catch (error) {
    const errorResponse: SyncFetchResponse = {
      error: error instanceof Error ? error.message : String(error),
      headers: {},
      status: 0,
      statusText: "Error",
      text: "",
    };
    return JSON.stringify(errorResponse);
  }
}

/**
 * Installs the HTTP Host Bridge for MicroPython (`requests`, `urequests`,
 * `urllib.request`) with a private JavaScript callable that enforces
 * `@glyphide/network-policy`. Removes the temporary global binding in a
 * `finally` block.
 *
 * @param mp - The MicroPython runtime instance.
 * @param options - Policy and timeout options for the HTTP Host Bridge.
 */
export function installHttpClient(
  mp: MicroPythonInstance,
  options: HttpClientOptions = {}
): void {
  const resolvedOptions: ResolvedHttpClientOptions = {
    allowPrivateNetwork: options.allowPrivateNetwork === true,
    maxFetchResponseBytes:
      options.maxFetchResponseBytes ?? DEFAULT_MAX_FETCH_RESPONSE_BYTES,
    timeoutMs: options.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS,
  };

  const hostRecord = globalThis as Record<string, unknown>;
  hostRecord[BRIDGE_GLOBAL_KEY] = (requestJson: string): string =>
    executeSyncHttpRequest(requestJson, resolvedOptions);

  try {
    mp.runPython(PYTHON_HTTP_BRIDGE_SCRIPT);
  } finally {
    Reflect.deleteProperty(globalThis, BRIDGE_GLOBAL_KEY);
  }
}
