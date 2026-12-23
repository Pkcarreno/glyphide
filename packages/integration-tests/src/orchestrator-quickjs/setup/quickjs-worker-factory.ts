import type { EngineTransportFactory } from "@glyphide/orchestrator/transport";
import { createDirectTransport } from "@glyphide/orchestrator/transport";
import { QuickJSEngineAdapter } from "@glyphide/quickjs-engine/adapter";
import type {
  QuickJSEngineConfig,
  QuickJSOutputPayload,
} from "@glyphide/quickjs-engine/types";

/**
 * Creates a direct-transport factory with explicit constructor-level adapter options.
 * Used by local HTTP integration tests without weakening the default secure factory.
 */
export function createQuickJSWorkerFactory(
  config: QuickJSEngineConfig = {}
): EngineTransportFactory<QuickJSOutputPayload> {
  return () => {
    const adapter = new QuickJSEngineAdapter(config);
    return createDirectTransport(adapter);
  };
}

/**
 * Creates an in-process direct transport connected to QuickJSEngineAdapter.
 * Eliminates DOM Worker polyfills and asynchronous setTimeout latency.
 */
export const createQuickJSWorker: EngineTransportFactory<QuickJSOutputPayload> =
  createQuickJSWorkerFactory();
