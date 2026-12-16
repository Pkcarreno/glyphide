import type { EngineWorkerFactory } from "@glyphide/orchestrator";
import type { MicropythonOutputPayload } from "./types.ts";

/**
 * Factory function to create a new Web Worker running the MicroPython engine.
 * The consumer must bundle or serve the worker file correctly.
 *
 * @public
 */
export const createMicropythonWorker: EngineWorkerFactory<
  MicropythonOutputPayload
> = () =>
  new Worker(new URL("../worker/micropython-worker.mjs", import.meta.url), {
    type: "module",
  });
