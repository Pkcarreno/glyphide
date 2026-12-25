import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SecurityTestContext } from "../helpers/engine-factory.ts";
import {
  createSecurityContext,
  disposeAll,
} from "../helpers/engine-factory.ts";
import {
  expectSecureRejection,
  isVulnerabilityObserved,
  QJS_RECOVERY_AFTER_BLOCKED_FETCH,
  QJS_RECOVERY_AFTER_THROWN,
} from "../helpers/security-test-utils.ts";

/**
 * QuickJS error-recovery probes.
 *
 * Verifies that the engine remains usable after a guest statement
 * throws or after a fetch is rejected by network policy.
 *
 * @public
 */
describe("QuickJS: error recovery", () => {
  let ctx: SecurityTestContext;

  beforeEach(async () => {
    ctx = await createSecurityContext("quickjs", {
      memoryLimit: 10 * 1024 * 1024,
      timeout: 5000,
    });
  });

  afterEach(() => {
    disposeAll(ctx);
  });

  it(`${QJS_RECOVERY_AFTER_BLOCKED_FETCH.id}: ${QJS_RECOVERY_AFTER_BLOCKED_FETCH.title}`, async () => {
    const hostileOutput = await ctx.runPoC(
      QJS_RECOVERY_AFTER_BLOCKED_FETCH.poc,
      200
    );
    expect(
      isVulnerabilityObserved(hostileOutput, QJS_RECOVERY_AFTER_BLOCKED_FETCH)
    ).toBe(false);
    expectSecureRejection(hostileOutput, QJS_RECOVERY_AFTER_BLOCKED_FETCH);
    expect(hostileOutput.toLowerCase()).toContain("policy");

    const followUpOutput = await ctx.runPoC(
      "console.log('RECOVERED: 1+1 =', 1 + 1)",
      50
    );
    expect(followUpOutput).toContain("RECOVERED: 1+1 = 2");
  });

  it(`${QJS_RECOVERY_AFTER_THROWN.id}: ${QJS_RECOVERY_AFTER_THROWN.title}`, async () => {
    // First run: the guest throws. The orchestrator must surface the
    // error, NOT silently keep the broken context.
    const firstRun = await ctx.runPoC(QJS_RECOVERY_AFTER_THROWN.poc, 50);
    // The run rejected, which `runPoC` surfaces as a captured output
    // entry of type "error" or "stderr". Either way, the message
    // should mention the intentional error.
    expect(firstRun.toLowerCase()).toMatch(RECOVERY_RE);

    // Second run on the same context: must succeed. If the adapter
    // leaks the broken context, this run will either hang or fail
    // with the same exception.
    const followUp = await ctx.runPoC(
      "console.log('RECOVERED: 1+1 =', 1 + 1)",
      50
    );
    expect(followUp).toContain("RECOVERED");
  });
});

const RECOVERY_RE = /intentional|throw|error/u;
