import { afterEach, describe, expect, it, vi } from "vitest";
import { createMicropythonWorker } from "./worker-factory.ts";

const MICROPYTHON_WORKER_PATH_REGEX = /\/worker\/micropython-worker\.mjs$/u;

describe("createMicropythonWorker", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("constructs a module Web Worker targeting micropython-worker.mjs", () => {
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

    const worker = createMicropythonWorker();

    expect(worker).toBeDefined();
    expect(workerStub).toHaveBeenCalledTimes(1);
    const [workerUrl, workerOptions] = workerStub.mock.calls[0] as [
      URL,
      WorkerOptions,
    ];
    expect(workerUrl).toBeInstanceOf(URL);
    expect(workerUrl.href).toMatch(MICROPYTHON_WORKER_PATH_REGEX);
    expect(workerOptions).toEqual({ type: "module" });
  });
});
