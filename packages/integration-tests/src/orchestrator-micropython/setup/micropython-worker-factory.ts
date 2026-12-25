import { MicropythonEngineAdapter } from "@glyphide/micropython-engine/adapter";
import type {
  MicropythonEngineConfig,
  MicropythonOutputPayload,
} from "@glyphide/micropython-engine/types";
import type { EngineTransportFactory } from "@glyphide/orchestrator/transport";
import { createDirectTransport } from "@glyphide/orchestrator/transport";

/**
 * Creates a direct-transport factory with explicit constructor-level adapter options.
 * Used by local HTTP integration tests without weakening the default secure factory.
 */
export function createMicropythonWorkerFactory(
  config: MicropythonEngineConfig = {}
): EngineTransportFactory<MicropythonOutputPayload> {
  return () => {
    const adapter = new MicropythonEngineAdapter(config);
    return createDirectTransport(adapter);
  };
}

/**
 * Creates an in-process direct transport connected to MicropythonEngineAdapter.
 * Eliminates DOM Worker polyfills and asynchronous setTimeout latency.
 */
export const createMicropythonWorker: EngineTransportFactory<MicropythonOutputPayload> =
  createMicropythonWorkerFactory();
