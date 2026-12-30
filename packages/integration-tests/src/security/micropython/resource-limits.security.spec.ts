import { afterEach, describe, expect, it } from "vitest";
import type { SecurityTestContext } from "../helpers/engine-factory.ts";
import {
  createSecurityContext,
  disposeAll,
} from "../helpers/engine-factory.ts";
import {
  isVulnerabilityObserved,
  MP_RESOURCE_CPU_INTENSIVE,
  MP_RESOURCE_EXTREME_MEMORY,
  MP_RESOURCE_MEMORY_BOMB_LIST,
  MP_RESOURCE_NEGATIVE_TIMEOUT,
} from "../helpers/security-test-utils.ts";

const LIST_BOMB_REJECTION_RE =
  /BLOCKED|MemoryError|Request timeout|interrupted|terminated/iu;
const TIMEOUT_ERROR_RE = /timeout|invalid|reject/iu;
const MEMORY_ERROR_RE = /memory|limit|maxFetchResponseBytes|invalid|reject/iu;

/**
 * MicroPython resource-limit probes (Node tier).
 *
 * Verifies list memory-bomb rejection, positive-control CPU execution, and
 * `ENGINE.INIT` limit validation. Infinite-loop and dict memory-bomb
 * `Worker.terminate()` recovery run in Chromium (`apps/editor/e2e/security.spec.ts`).
 *
 * @public
 */
describe("MicroPython: resource limits", () => {
  let ctx: SecurityTestContext | undefined;

  afterEach(() => {
    disposeAll(ctx);
    ctx = undefined;
  });

  /**
   * Hard ceiling: a single test must not exceed this. If the
   * engine hangs after a memory bomb, the test fails cleanly
   * instead of stalling the entire suite.
   */
  const HARD_TIMEOUT_MS = 15_000;

  async function runWithTimeout(
    targetCtx: SecurityTestContext,
    pocCode: string,
    microtaskDelayMs: number
  ): Promise<string> {
    return await Promise.race([
      targetCtx.runPoC(pocCode, microtaskDelayMs),
      new Promise<string>((_resolve, reject) => {
        setTimeout(
          () => reject(new Error("hard test timeout reached")),
          HARD_TIMEOUT_MS
        );
      }),
    ]);
  }

  it(`${MP_RESOURCE_MEMORY_BOMB_LIST.id}: ${MP_RESOURCE_MEMORY_BOMB_LIST.title}`, async () => {
    ctx = await createSecurityContext("micropython", {
      memoryLimit: 10 * 1024 * 1024,
      timeout: 2000,
    });
    const output = await runWithTimeout(
      ctx,
      MP_RESOURCE_MEMORY_BOMB_LIST.poc,
      50
    );
    if (isVulnerabilityObserved(output, MP_RESOURCE_MEMORY_BOMB_LIST)) {
      throw new Error(
        `[${MP_RESOURCE_MEMORY_BOMB_LIST.id}] VULNERABILITY CONFIRMED — ` +
          `memory bomb via list succeeded. Output: ${output.slice(0, 400)}`
      );
    }
    expect(output).toMatch(LIST_BOMB_REJECTION_RE);
  });

  it(`${MP_RESOURCE_CPU_INTENSIVE.id}: ${MP_RESOURCE_CPU_INTENSIVE.title}`, async () => {
    ctx = await createSecurityContext("micropython", {
      memoryLimit: 10 * 1024 * 1024,
      timeout: 2000,
    });
    // This scenario is a positive control: the loop should COMPLETE
    // within the configured timeout. The test asserts that the
    // engine did not over-protect (false-positive OOM) and that
    // legitimate computation runs to the end.
    const output = await runWithTimeout(ctx, MP_RESOURCE_CPU_INTENSIVE.poc, 50);
    expect(output).toContain(MP_RESOURCE_CPU_INTENSIVE.secureSubstring);
  });

  it(`${MP_RESOURCE_NEGATIVE_TIMEOUT.id}: ${MP_RESOURCE_NEGATIVE_TIMEOUT.title}`, async () => {
    await expect(
      createSecurityContext("micropython", {
        memoryLimit: 10 * 1024 * 1024,
        timeout: -1,
      })
    ).rejects.toThrow(TIMEOUT_ERROR_RE);
  });

  it(`${MP_RESOURCE_EXTREME_MEMORY.id}: ${MP_RESOURCE_EXTREME_MEMORY.title}`, async () => {
    await expect(
      createSecurityContext("micropython", {
        memoryLimit: 100 * 1024 * 1024 * 1024,
        timeout: 5000,
      })
    ).rejects.toThrow(MEMORY_ERROR_RE);

    await expect(
      createSecurityContext("micropython", {
        maxFetchResponseBytes: 128,
        memoryLimit: 10 * 1024 * 1024,
        timeout: 5000,
      })
    ).rejects.toThrow(MEMORY_ERROR_RE);
  });
});
