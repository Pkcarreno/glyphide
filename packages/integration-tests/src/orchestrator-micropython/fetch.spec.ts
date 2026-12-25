import { EngineOrchestrator } from "@glyphide/orchestrator";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import type { TestServer } from "../shared/test-server.ts";
import { createTestServer } from "../shared/test-server.ts";
import {
  createMicropythonWorker,
  createMicropythonWorkerFactory,
} from "./setup/micropython-worker-factory.ts";

describe("Orchestrator + Micropython Fetch Integration", () => {
  let server: TestServer;
  let orchestrator: EngineOrchestrator;
  let outputs: Array<{ data: unknown; type: string }> = [];

  beforeAll(async () => {
    server = createTestServer();
    await server.start();
    if (typeof globalThis.location !== "undefined") {
      try {
        globalThis.location.href = `${server.url}/`;
      } catch {
        // ignore
      }
    }
  });

  beforeEach(() => {
    outputs = [];
    orchestrator = new EngineOrchestrator({
      createWorker: createMicropythonWorkerFactory({
        allowPrivateNetwork: true,
      }),
      events: {
        onOutput: (payload) =>
          outputs.push({
            data: payload.data,
            type: payload.type,
          }),
      },
    });
  });

  afterEach(() => {
    orchestrator.terminate();
  });

  afterAll(async () => {
    await server.stop();
  });

  it("performs GET requests and parses JSON", async () => {
    await orchestrator.init();
    await orchestrator.run(`
import requests
import json

try:
    res = requests.get("${server.url}/json")
    print(json.dumps(res.json()))
except Exception as e:
    print(f"Error: {e}")
    `);

    const logOutputs = outputs.filter((o) => o.type === "stdout");
    expect(logOutputs.length).toBeGreaterThan(0);

    const loggedValue = logOutputs[0].data as string;
    expect(loggedValue).toContain('{"message": "success"}');
  });

  // NOTE: happy-dom's synchronous XMLHttpRequest drops POST payloads.
  // This test is skipped in the vitest environment but the underlying implementation
  // works correctly in real browsers.
  // biome-ignore lint/suspicious/noSkippedTests: happy-dom bug
  it.skip("performs POST requests with payloads and headers", async () => {
    await orchestrator.init();
    await orchestrator.run(`
import requests
import json

try:
    headers = {"Content-Type": "application/json", "X-Custom": "test-header"}
    res = requests.post("${server.url}/echo", json={"hello": "world"}, headers=headers)
    print(json.dumps(res.json()))
except Exception as e:
    print(f"Error: {e}")
    `);

    const logOutputs = outputs.filter((o) => o.type === "stdout");
    expect(logOutputs.length).toBeGreaterThan(0);

    const loggedValue = logOutputs[0].data as string;
    const parsed = JSON.parse(loggedValue);

    expect(parsed.body).toBe('{"hello": "world"}');
    expect(parsed.headers["content-type"]).toBe("application/json");
    expect(parsed.headers["x-custom"]).toBe("test-header");
  });

  it("handles non-200 HTTP status codes", async () => {
    await orchestrator.init();
    await orchestrator.run(`
import requests

try:
    res = requests.get("${server.url}/status/404")
    print(res.status_code)
except Exception as e:
    print(f"Error: {e}")
    `);

    const logOutputs = outputs.filter((o) => o.type === "stdout");
    expect(logOutputs.length).toBeGreaterThan(0);

    const loggedValue = logOutputs[0].data as string;
    expect(loggedValue).toContain("404");
  });

  it("strips Set-Cookie response headers from /sensitive", async () => {
    await orchestrator.init();
    await orchestrator.run(`
import json
import requests

res = requests.get("${server.url}/sensitive")
print(json.dumps({
    "hasSetCookie": "set-cookie" in res.headers,
    "contentType": res.headers.get("content-type"),
}))
    `);

    const logOutputs = outputs.filter((o) => o.type === "stdout");
    expect(logOutputs.length).toBeGreaterThan(0);
    expect(JSON.parse(String(logOutputs[0].data))).toEqual({
      contentType: "application/json",
      hasSetCookie: false,
    });
  });

  it("rejects oversized responses from /large under the default 4 MB cap", async () => {
    await orchestrator.init();
    await orchestrator.run(`
import requests

try:
    res = requests.get("${server.url}/large")
    print(f"UNEXPECTED:{len(res.text)}")
except Exception as e:
    print(str(e))
    `);

    const logOutputs = outputs.filter((o) => o.type === "stdout");
    expect(logOutputs.length).toBeGreaterThan(0);
    expect(String(logOutputs[0].data)).toContain(
      "Blocked by fetch network policy: response size exceeds maximum limit"
    );
  });

  it("blocks local server on default factory even when allowPrivateNetwork is passed over RPC", async () => {
    const defaultOutputs: Array<{ data: unknown; type: string }> = [];
    const defaultOrchestrator = new EngineOrchestrator({
      createWorker: createMicropythonWorker,
      events: {
        onOutput: (payload) =>
          defaultOutputs.push({ data: payload.data, type: payload.type }),
      },
    });
    try {
      await defaultOrchestrator.init({ allowPrivateNetwork: true } as never);
      await defaultOrchestrator.run(`
import requests

try:
    requests.get("${server.url}/json")
    print("unexpected-allow")
except Exception as e:
    print(str(e))
      `);

      const logOutputs = defaultOutputs.filter((o) => o.type === "stdout");
      expect(logOutputs.length).toBeGreaterThan(0);
      expect(String(logOutputs[0].data)).toContain(
        "Blocked by fetch network policy"
      );
    } finally {
      defaultOrchestrator.terminate();
    }
  });
});
