/// <reference path="./micropython.d.ts" />
import { loadMicroPython } from "@micropython/micropython-webassembly-pyscript/micropython.mjs";
import wasmUrl from "@micropython/micropython-webassembly-pyscript/micropython.wasm?url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installHttpClient } from "./http-client.ts";
import { isolateJsBridge } from "./js-bridge-isolation.ts";

interface RecordedXhrCall {
  body: string | null;
  headers: Record<string, string>;
  isAsync: boolean;
  method: string;
  timeout: number;
  url: string;
  withCredentials: boolean;
}

interface MockXhrResponse {
  headers?: string;
  responseText?: string;
  responseURL?: string;
  status?: number;
  statusText?: string;
}

const resolvedWasmUrl = wasmUrl.startsWith("/@fs")
  ? wasmUrl.replace("/@fs", "")
  : wasmUrl;

function createRecordingXhr(
  responder: (call: RecordedXhrCall) => MockXhrResponse
): {
  calls: RecordedXhrCall[];
  MockXhr: typeof XMLHttpRequest;
} {
  const calls: RecordedXhrCall[] = [];

  class RecordingXMLHttpRequest {
    status = 0;
    statusText = "";
    responseText = "";
    responseURL = "";
    withCredentials = true;
    timeout = 0;
    #currentCall: RecordedXhrCall | null = null;
    #responseHeaders = "";

    open(method: string, url: string, isAsync = true): void {
      this.#currentCall = {
        body: null,
        headers: {},
        isAsync,
        method,
        timeout: this.timeout,
        url,
        withCredentials: this.withCredentials,
      };
      calls.push(this.#currentCall);
    }

    setRequestHeader(key: string, value: string): void {
      if (this.#currentCall) {
        this.#currentCall.headers[key] = value;
      }
    }

    send(body: string | null = null): void {
      if (!this.#currentCall) {
        return;
      }
      this.#currentCall.body = body;
      this.#currentCall.timeout = this.timeout;
      this.#currentCall.withCredentials = this.withCredentials;
      const reply = responder(this.#currentCall);
      this.status = reply.status ?? 200;
      this.statusText = reply.statusText ?? "OK";
      this.responseText = reply.responseText ?? "";
      this.responseURL = reply.responseURL ?? this.#currentCall.url;
      this.#responseHeaders = reply.headers ?? "";
    }

    getAllResponseHeaders(): string {
      return this.#responseHeaders;
    }
  }

  return {
    calls,
    MockXhr: RecordingXMLHttpRequest as unknown as typeof XMLHttpRequest,
  };
}

async function createRuntimeWithStdout() {
  const stdoutLines: string[] = [];
  const mp = await loadMicroPython({
    stderr: (text) => stdoutLines.push(text),
    stdout: (text) => stdoutLines.push(text),
    url: resolvedWasmUrl,
  });
  return { mp, stdoutLines };
}

describe("http-client", () => {
  const originalXhr = globalThis.XMLHttpRequest;

  beforeEach(() => {
    const { MockXhr } = createRecordingXhr((call) => ({
      headers: "Content-Type: application/json\r\nServer: MockServer\r\n",
      responseText: JSON.stringify({ method: call.method, success: true }),
      status: 200,
      statusText: "OK",
    }));
    globalThis.XMLHttpRequest = MockXhr;
  });

  afterEach(() => {
    globalThis.XMLHttpRequest = originalXhr;
  });

  it("provides urequests, requests, and urllib.request through a private closed-over bridge after import js isolation", async () => {
    const { mp, stdoutLines } = await createRuntimeWithStdout();

    installHttpClient(mp);
    expect("__micropython_fetch_sync" in globalThis).toBe(false);

    isolateJsBridge(mp);

    mp.runPython(`
import json
import urequests
import requests
import urllib.request

u_res = urequests.get("https://api.example.com/data")
r_res = requests.post("https://api.example.com/data", json={"test": 123})
urllib_res = urllib.request.urlopen("https://api.example.com/data")

print(json.dumps({
    "urequests": u_res.json()["success"],
    "requests": r_res.json()["method"],
    "urllib": "success" in urllib_res.read().decode("utf-8"),
}))
`);

    expect(JSON.parse(stdoutLines.join(""))).toEqual({
      requests: "POST",
      urequests: true,
      urllib: true,
    });
  });

  it("deletes the temporary global bridge binding even if installation fails", () => {
    const failingRuntime = {
      runPython: () => {
        throw new Error("simulated python init failure");
      },
      runPythonAsync: () => Promise.resolve(),
    };

    expect(() => installHttpClient(failingRuntime)).toThrow(
      "simulated python init failure"
    );
    expect("__micropython_fetch_sync" in globalThis).toBe(false);
  });

  it("blocks private, loopback, metadata, link-local, CGNAT, private IPv6, non-HTTP, and credentialed URLs before XHR.open()", async () => {
    const { calls, MockXhr } = createRecordingXhr(() => ({
      responseText: "should-never-run",
      status: 200,
    }));
    globalThis.XMLHttpRequest = MockXhr;

    const { mp, stdoutLines } = await createRuntimeWithStdout();
    installHttpClient(mp);
    isolateJsBridge(mp);

    const blockedUrls = [
      "http://127.0.0.1/admin",
      "http://localhost:8080/json",
      "http://api.localhost/secret",
      "http://[::1]/",
      "http://10.0.0.1/internal",
      "http://172.16.0.1/internal",
      "http://192.168.1.1/router",
      "http://169.254.169.254/latest/meta-data/",
      "http://[fe80::1]/link-local",
      "http://100.64.0.1/cgnat",
      "http://[fc00::1]/ula",
      "http://[::ffff:127.0.0.1]/mapped",
      "http://[::ffff:169.254.169.254]/mapped-meta",
      "file:///etc/passwd",
      "ftp://example.com/file",
      "javascript:alert(1)",
      "https://user:pass@example.com/secret",
    ];

    mp.runPython(`
import json
import requests
import urllib.request

urls = ${JSON.stringify(blockedUrls)}
results = []
for url in urls:
    try:
        requests.get(url)
        results.append(f"ALLOWED:{url}")
    except Exception as e:
        results.append(str(e))

try:
    urllib.request.urlopen("http://127.0.0.1/via-urllib")
    results.append("ALLOWED:urllib")
except Exception as e:
    results.append(str(e))

print(json.dumps(results))
`);

    expect(calls).toHaveLength(0);
    const results = JSON.parse(stdoutLines.join("")) as string[];
    expect(results).toHaveLength(blockedUrls.length + 1);
    for (const message of results) {
      expect(message).toContain("Blocked by fetch network policy");
    }
  });

  it("forces withCredentials = false, strips sensitive request/response headers, and clamps request timeouts", async () => {
    const { calls, MockXhr } = createRecordingXhr(() => ({
      headers: [
        "Content-Type: application/json",
        "Set-Cookie: session=leaked; HttpOnly",
        "SET-COOKIE2: legacy=leaked",
        "X-Safe: visible",
      ].join("\r\n"),
      responseText: JSON.stringify({ ok: true }),
      status: 200,
      statusText: "OK",
    }));
    globalThis.XMLHttpRequest = MockXhr;

    const { mp, stdoutLines } = await createRuntimeWithStdout();
    installHttpClient(mp, { timeoutMs: 5000 });
    isolateJsBridge(mp);

    mp.runPython(`
import json
import requests

headers = {
    "Cookie": "session=stolen",
    "Authorization": "Bearer secret",
    "Proxy-Authorization": "Basic secret",
    "X-Custom": "allowed-value",
}

r1 = requests.get("https://api.example.com/default-timeout", headers=headers)
r2 = requests.get("https://api.example.com/short-timeout", timeout=1.5)
r3 = requests.get("https://api.example.com/long-timeout", timeout=60)
r4 = requests.get("https://api.example.com/zero-timeout", timeout=0)

print(json.dumps({
    "status": r1.status_code,
    "headers": r1.headers,
}))
`);

    expect(calls).toHaveLength(4);
    expect(calls[0]?.withCredentials).toBe(false);
    expect(calls[0]?.isAsync).toBe(false);
    expect(calls[0]?.headers).toEqual({ "X-Custom": "allowed-value" });
    expect(calls[0]?.timeout).toBe(5000);
    expect(calls[1]?.timeout).toBe(1500);
    expect(calls[2]?.timeout).toBe(5000);
    expect(calls[3]?.timeout).toBe(5000);

    const parsed = JSON.parse(stdoutLines.join("")) as {
      headers: Record<string, string>;
      status: number;
    };
    expect(parsed.status).toBe(200);
    expect(parsed.headers["content-type"]).toBe("application/json");
    expect(parsed.headers["x-safe"]).toBe("visible");
    expect("set-cookie" in parsed.headers).toBe(false);
    expect("set-cookie2" in parsed.headers).toBe(false);
  });

  it("caps XHR timeout to signed 32-bit bounds so large adapter timeouts cannot wrap to zero", async () => {
    const { calls, MockXhr } = createRecordingXhr(() => ({
      responseText: "ok",
      status: 200,
    }));
    globalThis.XMLHttpRequest = MockXhr;

    const { mp } = await createRuntimeWithStdout();
    installHttpClient(mp, { timeoutMs: 2 ** 32 });
    isolateJsBridge(mp);

    mp.runPython(`
import requests
requests.get("https://api.example.com/wrap-check")
`);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.timeout).toBe(2_147_483_647);
  });

  it("blocks redirects to disallowed targets via final responseURL", async () => {
    const { calls, MockXhr } = createRecordingXhr((call) => {
      if (call.url.includes("/to-metadata")) {
        return {
          responseText: "SECRET_IAM_CREDENTIALS",
          responseURL: "http://169.254.169.254/latest/meta-data/",
          status: 200,
        };
      }
      return {
        responseText: "PUBLIC_REDIRECT_OK",
        responseURL: "https://cdn.example.com/final",
        status: 200,
      };
    });
    globalThis.XMLHttpRequest = MockXhr;

    const { mp, stdoutLines } = await createRuntimeWithStdout();
    installHttpClient(mp);
    isolateJsBridge(mp);

    mp.runPython(`
import json
import requests

out = {}
try:
    res = requests.get("https://api.example.com/to-metadata")
    out["blocked_redirect"] = f"LEAKED:{res.text}"
except Exception as e:
    out["blocked_redirect"] = str(e)

ok_res = requests.get("https://api.example.com/to-public")
out["allowed_redirect"] = ok_res.text

print(json.dumps(out))
`);

    expect(calls).toHaveLength(2);
    const parsed = JSON.parse(stdoutLines.join("")) as {
      allowed_redirect: string;
      blocked_redirect: string;
    };
    expect(parsed.blocked_redirect).toContain(
      "Blocked by fetch network policy"
    );
    expect(parsed.blocked_redirect).not.toContain("SECRET_IAM_CREDENTIALS");
    expect(parsed.allowed_redirect).toBe("PUBLIC_REDIRECT_OK");
  });

  it("rejects responses exceeding maxFetchResponseBytes on Content-Length and UTF-8 body size", async () => {
    const { MockXhr } = createRecordingXhr((call) => {
      if (call.url.includes("/header-too-big")) {
        return {
          headers: "Content-Length: 4096\r\nContent-Type: text/plain\r\n",
          responseText: "small-body-but-large-header",
          status: 200,
        };
      }
      if (call.url.includes("/utf8-too-big")) {
        // 300 4-byte emoji characters = 600 UTF-16 code units, 1200 UTF-8 bytes (> 1024).
        return {
          headers: "Content-Type: text/plain; charset=utf-8\r\n",
          responseText: "😀".repeat(300),
          status: 200,
        };
      }
      return {
        headers: "Content-Length: 1024\r\n",
        responseText: "a".repeat(1024),
        status: 200,
      };
    });
    globalThis.XMLHttpRequest = MockXhr;

    const { mp, stdoutLines } = await createRuntimeWithStdout();
    installHttpClient(mp, { maxFetchResponseBytes: 1024 });
    isolateJsBridge(mp);

    mp.runPython(`
import json
import requests

results = {}
for name in ("header-too-big", "utf8-too-big", "exact-fit"):
    try:
        res = requests.get(f"https://api.example.com/{name}")
        results[name] = f"OK:{len(res.text)}"
    except Exception as e:
        results[name] = str(e)

print(json.dumps(results))
`);

    const parsed = JSON.parse(stdoutLines.join("")) as Record<string, string>;
    expect(parsed["header-too-big"]).toContain(
      "Blocked by fetch network policy: response size exceeds maximum limit of 1024 bytes."
    );
    expect(parsed["utf8-too-big"]).toContain(
      "Blocked by fetch network policy: response size exceeds maximum limit of 1024 bytes."
    );
    expect(parsed["exact-fit"]).toBe("OK:1024");
  });

  it("permits private network targets only when allowPrivateNetwork is true while still blocking non-HTTP schemes and embedded credentials", async () => {
    const { calls, MockXhr } = createRecordingXhr(() => ({
      responseText: "local-ok",
      status: 200,
    }));
    globalThis.XMLHttpRequest = MockXhr;

    const { mp, stdoutLines } = await createRuntimeWithStdout();
    installHttpClient(mp, { allowPrivateNetwork: true });
    isolateJsBridge(mp);

    mp.runPython(`
import json
import requests

out = {}
out["local"] = requests.get("http://127.0.0.1:8080/json").text
for label, url in (
    ("file", "file:///etc/passwd"),
    ("creds", "http://user:pass@127.0.0.1:8080/json"),
):
    try:
        requests.get(url)
        out[label] = "ALLOWED"
    except Exception as e:
        out[label] = str(e)

print(json.dumps(out))
`);

    expect(calls).toHaveLength(1);
    const parsed = JSON.parse(stdoutLines.join("")) as Record<string, string>;
    expect(parsed.local).toBe("local-ok");
    expect(parsed.file).toContain("Blocked by fetch network policy");
    expect(parsed.creds).toContain("Blocked by fetch network policy");
  });
});
