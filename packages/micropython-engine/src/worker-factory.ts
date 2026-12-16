import type { EngineWorkerFactory } from "@glyphide/orchestrator";
import type { MicropythonOutputPayload } from "./types.ts";

/**
 * Factory function to create a new Web Worker running the MicroPython engine.
 * The worker file must be bundled or served correctly by the consumer.
 *
 * @public
 */
export const createMicropythonWorker: EngineWorkerFactory<
  MicropythonOutputPayload
> = () =>
  new Worker(new URL("../worker/micropython-worker.mjs", import.meta.url), {
    type: "module",
  });
