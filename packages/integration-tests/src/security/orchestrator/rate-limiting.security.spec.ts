import { EngineOrchestrator } from "@glyphide/orchestrator";
import type { EngineTransportFactory } from "@glyphide/orchestrator/transport";
import type { QuickJSOutputPayload } from "@glyphide/quickjs-engine/types";
import { afterEach, describe, expect, it } from "vitest";
import { createQuickJSWorker } from "../../orchestrator-quickjs/setup/quickjs-worker-factory.ts";

/**
 * Orchestrator Transport lifecycle probes.
 *
 * Verifies that rapid sequential and concurrent init/terminate cycles
 * release every created Transport cleanly on Terminate.
 *
 * @public
 */
describe("Orchestrator: Transport lifecycle", () => {
  let orchestrators: EngineOrchestrator[] = [];

  afterEach(() => {
    for (const orchestrator of orchestrators) {
      orchestrator.terminate();
    }
    orchestrators = [];
  });

  it("R-SEC-ORC-01: rapid engine creation does not leak Transports", async () => {
    let activeTransportCount = 0;

    const createTrackedTransport: EngineTransportFactory<
      QuickJSOutputPayload
    > = () => {
      const transport = createQuickJSWorker();
      activeTransportCount += 1;
      let isTerminated = false;

      return {
        on: (handler) => transport.on(handler),
        postMessage: (message, transfer) => {
          transport.postMessage(message, transfer);
        },
        terminate: () => {
          if (!isTerminated) {
            isTerminated = true;
            activeTransportCount -= 1;
          }
          transport.terminate?.();
        },
      };
    };

    const cycleCount = 5;

    // Sequential init -> terminate cycles verify deterministic Transport termination.
    const runCycle = async (index: number): Promise<void> => {
      if (index >= cycleCount) {
        return;
      }
      const orchestrator = new EngineOrchestrator({
        createTransport: createTrackedTransport,
      });
      orchestrators.push(orchestrator);
      await orchestrator.init({
        memoryLimit: 10 * 1024 * 1024,
        timeout: 5000,
      });
      expect(activeTransportCount).toBe(1);
      orchestrator.terminate();
      expect(activeTransportCount).toBe(0);
      await runCycle(index + 1);
    };
    await runCycle(0);

    // Concurrent orchestrators must run independently and release every Transport on Terminate.
    const concurrentCount = 3;
    const concurrentOrchestrators = Array.from(
      { length: concurrentCount },
      () =>
        new EngineOrchestrator({
          createTransport: createTrackedTransport,
        })
    );
    orchestrators.push(...concurrentOrchestrators);

    await Promise.all(
      concurrentOrchestrators.map((orchestrator) =>
        orchestrator.init({ memoryLimit: 10 * 1024 * 1024, timeout: 5000 })
      )
    );
    expect(activeTransportCount).toBe(concurrentCount);

    await Promise.all(
      concurrentOrchestrators.map((orchestrator) =>
        expect(orchestrator.run("1 + 1")).resolves.toBeUndefined()
      )
    );

    for (const orchestrator of concurrentOrchestrators) {
      orchestrator.terminate();
    }
    expect(activeTransportCount).toBe(0);
  });
});
