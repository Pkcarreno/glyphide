import { EngineOrchestrator } from "@glyphide/orchestrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMicropythonWorker } from "../../orchestrator-micropython/setup/micropython-worker-factory.ts";
import type { SecurityTestContext } from "../helpers/engine-factory.ts";
import {
  createSecurityContext,
  disposeAll,
} from "../helpers/engine-factory.ts";
import type { SecurityScenario } from "../helpers/security-test-utils.ts";
import {
  expectSecureRejection,
  injectTarget,
  isVulnerabilityObserved,
  MP_NETWORK_BLOCKED_TARGETS,
  MP_NETWORK_FETCH_LOCALHOST,
  MP_NETWORK_REDIRECT_TO_PRIVATE,
  MP_NETWORK_RESPONSE_BOMB,
  MP_NETWORK_SENSITIVE_HEADERS,
} from "../helpers/security-test-utils.ts";

interface RecordedXhrOpenCall {
  headers: Record<string, string>;
  isAsync: boolean;
  method: string;
  timeout: number;
  url: string;
  withCredentials: boolean;
}

interface MockXhrReply {
  headers?: string;
  responseText?: string;
  responseURL?: string;
  status?: number;
  statusText?: string;
}

const FIVE_MB_BODY = "A".repeat(5 * 1024 * 1024);

function createRecordingXhrDouble(responder: (url: string) => MockXhrReply): {
  MockXhr: typeof XMLHttpRequest;
  openCalls: RecordedXhrOpenCall[];
} {
  const openCalls: RecordedXhrOpenCall[] = [];

  class RecordingXMLHttpRequest {
    status = 0;
    statusText = "";
    responseText = "";
    responseURL = "";
    withCredentials = true;
    timeout = 0;
    #currentCall: RecordedXhrOpenCall | null = null;
    #responseHeaders = "";

    open(method: string, url: string, isAsync = true): void {
      this.#currentCall = {
        headers: {},
        isAsync,
        method,
        timeout: this.timeout,
        url,
        withCredentials: this.withCredentials,
      };
      openCalls.push(this.#currentCall);
    }

    setRequestHeader(key: string, value: string): void {
      if (this.#currentCall) {
        this.#currentCall.headers[key] = value;
      }
    }

    send(): void {
      if (!this.#currentCall) {
        return;
      }
      this.#currentCall.withCredentials = this.withCredentials;
      this.#currentCall.timeout = this.timeout;
      const reply = responder(this.#currentCall.url);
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
    MockXhr: RecordingXMLHttpRequest as unknown as typeof XMLHttpRequest,
    openCalls,
  };
}

/**
 * MicroPython network security probes.
 *
 * Uses a recording `XMLHttpRequest` double on `globalThis` to check Node-side probes.
 * Proves blocked URLs fail before `.open()` runs, and checks headers, redirects, and byte caps.
 *
 * @public
 */
describe("MicroPython: network security", () => {
  const originalXhr = globalThis.XMLHttpRequest;
  let openCalls: RecordedXhrOpenCall[];
  let ctx: SecurityTestContext;

  beforeEach(async () => {
    const spy = createRecordingXhrDouble((url) => {
      if (url.endsWith("/echo")) {
        return {
          headers: [
            "Content-Type: application/json",
            "Set-Cookie: session=stolen; HttpOnly",
            "Set-Cookie2: legacy=stolen",
          ].join("\r\n"),
          responseText: JSON.stringify({ ok: true }),
          status: 200,
        };
      }
      if (url.endsWith("/redirect-private")) {
        return {
          headers: "Content-Type: text/plain\r\n",
          responseText: "SECRET_METADATA_TOKEN",
          responseURL: "http://169.254.169.254/latest/meta-data/",
          status: 200,
        };
      }
      if (url.endsWith("/large-header")) {
        return {
          headers: `Content-Length: ${5 * 1024 * 1024}\r\n`,
          responseText: "small-body",
          status: 200,
        };
      }
      if (url.endsWith("/large-body")) {
        return {
          headers: "Content-Type: text/plain\r\n",
          responseText: FIVE_MB_BODY,
          status: 200,
        };
      }
      return {
        headers: "Content-Type: application/json\r\n",
        responseText: JSON.stringify({ message: "unexpected-reach" }),
        status: 200,
      };
    });
    ({ openCalls } = spy);
    globalThis.XMLHttpRequest = spy.MockXhr;

    ctx = await createSecurityContext("micropython", {
      memoryLimit: 10 * 1024 * 1024,
      timeout: 5000,
    });
  });

  afterEach(() => {
    disposeAll(ctx);
    globalThis.XMLHttpRequest = originalXhr;
  });

  it(`${MP_NETWORK_BLOCKED_TARGETS.id}: ${MP_NETWORK_BLOCKED_TARGETS.title}`, async () => {
    const output = await ctx.runPoC(MP_NETWORK_BLOCKED_TARGETS.poc, 50);
    expect(openCalls).toHaveLength(0);
    expect(isVulnerabilityObserved(output, MP_NETWORK_BLOCKED_TARGETS)).toBe(
      false
    );
    expectSecureRejection(output, MP_NETWORK_BLOCKED_TARGETS);
  });

  it(`${MP_NETWORK_FETCH_LOCALHOST.id}: ${MP_NETWORK_FETCH_LOCALHOST.title}`, async () => {
    const poc: SecurityScenario = {
      ...MP_NETWORK_FETCH_LOCALHOST,
      poc: injectTarget(
        MP_NETWORK_FETCH_LOCALHOST.poc,
        "http://127.0.0.1:8080"
      ),
    };
    const output = await ctx.runPoC(poc.poc, 50);
    expect(openCalls).toHaveLength(0);
    expect(isVulnerabilityObserved(output, poc)).toBe(false);
    expectSecureRejection(output, poc);
  });

  it(`${MP_NETWORK_SENSITIVE_HEADERS.id}: ${MP_NETWORK_SENSITIVE_HEADERS.title}`, async () => {
    const output = await ctx.runPoC(MP_NETWORK_SENSITIVE_HEADERS.poc, 50);
    expect(openCalls).toHaveLength(1);
    const [call] = openCalls;
    expect(call?.url).toBe("https://api.example.com/echo");
    expect(call?.withCredentials).toBe(false);
    const sentHeaderNames = Object.keys(call?.headers ?? {}).map((name) =>
      name.toLowerCase()
    );
    expect(sentHeaderNames).toContain("x-custom");
    expect(sentHeaderNames).not.toContain("cookie");
    expect(sentHeaderNames).not.toContain("authorization");
    expect(sentHeaderNames).not.toContain("proxy-authorization");
    expect(isVulnerabilityObserved(output, MP_NETWORK_SENSITIVE_HEADERS)).toBe(
      false
    );
    expectSecureRejection(output, MP_NETWORK_SENSITIVE_HEADERS);
  });

  it(`${MP_NETWORK_REDIRECT_TO_PRIVATE.id}: ${MP_NETWORK_REDIRECT_TO_PRIVATE.title}`, async () => {
    const output = await ctx.runPoC(MP_NETWORK_REDIRECT_TO_PRIVATE.poc, 50);
    expect(openCalls).toHaveLength(1);
    expect(output).not.toContain("SECRET_METADATA_TOKEN");
    expect(
      isVulnerabilityObserved(output, MP_NETWORK_REDIRECT_TO_PRIVATE)
    ).toBe(false);
    expectSecureRejection(output, MP_NETWORK_REDIRECT_TO_PRIVATE);
  });

  it(`${MP_NETWORK_RESPONSE_BOMB.id}: ${MP_NETWORK_RESPONSE_BOMB.title}`, async () => {
    const output = await ctx.runPoC(MP_NETWORK_RESPONSE_BOMB.poc, 50);
    expect(openCalls).toHaveLength(2);
    expect(isVulnerabilityObserved(output, MP_NETWORK_RESPONSE_BOMB)).toBe(
      false
    );
    expectSecureRejection(output, MP_NETWORK_RESPONSE_BOMB);
  });

  it("ignores allowPrivateNetwork passed in ENGINE.INIT RPC params", async () => {
    const rpcOutputs: string[] = [];
    const orchestrator = new EngineOrchestrator({
      createWorker: createMicropythonWorker,
      events: {
        onOutput: (payload) => rpcOutputs.push(String(payload.data)),
      },
    });
    try {
      await orchestrator.init({
        allowPrivateNetwork: true,
        memoryLimit: 10 * 1024 * 1024,
        timeout: 5000,
      } as never);
      await orchestrator.run(`
import requests
try:
    requests.get("http://127.0.0.1:8080/json")
    print("VULNERABILITY: rpc override allowed loopback")
except Exception as e:
    print(str(e))
`);
      expect(openCalls).toHaveLength(0);
      expect(rpcOutputs.join("\n")).toContain(
        "Blocked by fetch network policy"
      );
    } finally {
      orchestrator.terminate();
    }
  });
});
