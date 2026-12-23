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
  createQuickJSWorker,
  createQuickJSWorkerFactory,
} from "./setup/quickjs-worker-factory.ts";

function readFirstLogValue(
  outputs: Array<{ data: unknown; type: string }>
): string {
  const data = outputs.find((output) => output.type === "log")?.data as
    | Array<{ value: string }>
    | undefined;
  if (!data?.[0]) {
    throw new Error("Expected at least one log output token");
  }
  return data[0].value;
}

describe("Orchestrator + QuickJS Fetch Integration", () => {
  let server: TestServer;
  let orchestrator: EngineOrchestrator;
  let outputs: Array<{ data: unknown; type: string }> = [];

  beforeAll(async () => {
    server = createTestServer();
    await server.start();
  });

  beforeEach(() => {
    outputs = [];
    orchestrator = new EngineOrchestrator({
      createWorker: createQuickJSWorkerFactory({ allowPrivateNetwork: true }),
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
      fetch("${server.url}/json")
        .then(res => res.json())
        .then(data => console.log(JSON.stringify(data)))
        .catch(err => console.error(err.message));
    `);

    const logOutputs = outputs.filter((o) => o.type === "log");
    expect(logOutputs).toHaveLength(1);

    const loggedValue = (logOutputs[0].data as Array<{ value: unknown }>)[0]
      .value;
    expect(loggedValue).toBe('{"message":"success"}');
  });

  it("performs POST requests with payloads and headers", async () => {
    await orchestrator.init();
    await orchestrator.run(`
      fetch("${server.url}/echo", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Custom": "test-header" },
        body: JSON.stringify({ hello: "world" })
      })
        .then(res => res.json())
        .then(data => console.log(JSON.stringify(data)))
        .catch(err => console.error(err.message));
    `);

    const logOutputs = outputs.filter((o) => o.type === "log");
    expect(logOutputs).toHaveLength(1);

    const loggedValue = (logOutputs[0].data as Array<{ value: unknown }>)[0]
      .value as string;
    const parsed = JSON.parse(loggedValue);

    expect(parsed.body).toBe('{"hello":"world"}');
    expect(parsed.headers["content-type"]).toBe("application/json");
    expect(parsed.headers["x-custom"]).toBe("test-header");
  });

  it("handles non-200 HTTP status codes", async () => {
    await orchestrator.init();
    await orchestrator.run(`
      fetch("${server.url}/status/404")
        .then(res => console.log(res.status))
        .catch(err => console.error(err.message));
    `);

    const logOutputs = outputs.filter((o) => o.type === "log");
    expect(logOutputs).toHaveLength(1);

    const loggedValue = (logOutputs[0].data as Array<{ value: unknown }>)[0]
      .value;
    expect(loggedValue).toBe(404);
  });

  it("exposes Response metadata, headers, clone(), and arrayBuffer()", async () => {
    await orchestrator.init();
    await orchestrator.run(`
      fetch("${server.url}/json")
        .then(async (res) => {
          const copy = res.clone();
          const buf = await copy.arrayBuffer();
          const before = res.bodyUsed;
          const text = await res.text();
          console.log(JSON.stringify({
            ok: res.ok,
            status: res.status,
            statusText: res.statusText,
            url: res.url,
            custom: res.headers.get("x-custom"),
            before,
            after: res.bodyUsed,
            byteLength: buf.byteLength,
            text,
          }));
        });
    `);

    const loggedValue = readFirstLogValue(outputs);
    expect(JSON.parse(loggedValue)).toEqual({
      after: true,
      before: false,
      byteLength: 21,
      custom: "test-header",
      ok: true,
      status: 200,
      statusText: "OK",
      text: '{"message":"success"}',
      url: `${server.url}/json`,
    });
  });

  it("aborts slow requests via AbortController and AbortSignal.timeout()", async () => {
    await orchestrator.init();
    const startMs = Date.now();
    await orchestrator.run(`
      const controller = new AbortController();
      setTimeout(() => controller.abort(), 30);
      Promise.all([
        fetch("${server.url}/slow", { signal: controller.signal }).catch(e => e.name),
        fetch("${server.url}/slow", { signal: AbortSignal.timeout(40) }).catch(e => e.name),
      ]).then(results => console.log(JSON.stringify(results)));
    `);
    const elapsedMs = Date.now() - startMs;
    expect(elapsedMs).toBeLessThan(800);

    const loggedValue = readFirstLogValue(outputs);
    expect(JSON.parse(loggedValue)).toEqual(["AbortError", "TimeoutError"]);
  });

  it("omits Set-Cookie response headers from /sensitive", async () => {
    await orchestrator.init();
    await orchestrator.run(`
      fetch("${server.url}/sensitive")
        .then(res => console.log(res.headers.get("set-cookie"), res.headers.get("content-type")));
    `);

    expect(outputs[0]?.data).toEqual([
      { type: "null" },
      { type: "string", value: "application/json" },
    ]);
  });

  it("blocks local server on default factory even when allowPrivateNetwork is passed over RPC", async () => {
    const defaultOutputs: Array<{ data: unknown; type: string }> = [];
    const defaultOrchestrator = new EngineOrchestrator({
      createWorker: createQuickJSWorker,
      events: {
        onOutput: (payload) =>
          defaultOutputs.push({ data: payload.data, type: payload.type }),
      },
    });
    try {
      await defaultOrchestrator.init({ allowPrivateNetwork: true } as never);
      await defaultOrchestrator.run(`
        fetch("${server.url}/json")
          .then(() => console.log("unexpected-allow"))
          .catch(err => console.log(err.message));
      `);

      const loggedValue = readFirstLogValue(defaultOutputs);
      expect(loggedValue).toContain("Blocked by fetch network policy");
    } finally {
      defaultOrchestrator.terminate();
    }
  });
});
