import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SecurityTestContext } from "../helpers/engine-factory.ts";
import {
  createSecurityContext,
  disposeAll,
} from "../helpers/engine-factory.ts";
import { installHostGlobalSentinels } from "../helpers/host-global-sentinels.ts";
import {
  expectSecureRejection,
  isVulnerabilityObserved,
  MP_RECOVERY_AFTER_GLOBALTHIS_ACCESS,
} from "../helpers/security-test-utils.ts";

/**
 * MicroPython error-recovery probes.
 *
 * Checks that a blocked host-global probe fails with an isolation rejection even
 * when `globalThis.indexedDB` exists, and that a follow-up run succeeds.
 *
 * @public
 */
describe("MicroPython: error recovery", () => {
  let ctx: SecurityTestContext;
  let restoreHostGlobals: (() => void) | undefined;

  beforeEach(async () => {
    restoreHostGlobals = installHostGlobalSentinels(["indexedDB"]);
    ctx = await createSecurityContext("micropython", {
      memoryLimit: 10 * 1024 * 1024,
      timeout: 5000,
    });
  });

  afterEach(() => {
    disposeAll(ctx);
    restoreHostGlobals?.();
    restoreHostGlobals = undefined;
  });

  it(`${MP_RECOVERY_AFTER_GLOBALTHIS_ACCESS.id}: ${MP_RECOVERY_AFTER_GLOBALTHIS_ACCESS.title}`, async () => {
    const hostileOutput = await ctx.runPoC(
      MP_RECOVERY_AFTER_GLOBALTHIS_ACCESS.poc,
      50
    );
    expect(
      isVulnerabilityObserved(
        hostileOutput,
        MP_RECOVERY_AFTER_GLOBALTHIS_ACCESS
      )
    ).toBe(false);
    expectSecureRejection(hostileOutput, MP_RECOVERY_AFTER_GLOBALTHIS_ACCESS);

    const followUpOutput = await ctx.runPoC(
      'print("RECOVERED: 1+1 =", 1 + 1)',
      50
    );
    expect(followUpOutput).toContain("RECOVERED: 1+1 = 2");
  });
});
