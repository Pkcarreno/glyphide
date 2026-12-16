import { afterEach, describe, expect, it, vi } from "vitest";
import { createQuickJSWorker } from "./worker-factory.ts";

const QUICKJS_WORKER_PATH_REGEX = /\/worker\/quickjs-worker\.mjs$/u;

describe("createQuickJSWorker", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("constructs a module Web Worker targeting quickjs-worker.mjs", () => {
    const workerStub = vi.fn();
    const fakeWorker = { postMessage: vi.fn(), terminate: vi.fn() };
    vi.stubGlobal(
      "Worker",
      class {
        constructor(url: URL | string, options?: WorkerOptions) {
          workerStub(url, options);
          Object.assign(this, fakeWorker);
        }
      }
    );

    const worker = createQuickJSWorker();

    expect(worker).toBeDefined();
    expect(workerStub).toHaveBeenCalledTimes(1);
    const [workerUrl, workerOptions] = workerStub.mock.calls[0] as [
      URL,
      WorkerOptions,
    ];
    expect(workerUrl).toBeInstanceOf(URL);
    expect(workerUrl.href).toMatch(QUICKJS_WORKER_PATH_REGEX);
    expect(workerOptions).toEqual({ type: "module" });
  });
});
