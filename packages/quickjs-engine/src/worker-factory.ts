import type { EngineWorkerFactory } from "@glyphide/orchestrator";
import type { QuickJSOutputPayload } from "./types.ts";

/**
 * Factory function to create a new Web Worker running the QuickJS engine.
 * The worker file must be bundled or served correctly by the consumer.
 *
 * @public
 */
export const createQuickJSWorker: EngineWorkerFactory<
  QuickJSOutputPayload
> = () =>
  new Worker(new URL("../worker/quickjs-worker.mjs", import.meta.url), {
    type: "module",
  });
