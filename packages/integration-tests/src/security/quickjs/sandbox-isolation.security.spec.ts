import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SecurityTestContext } from "../helpers/engine-factory.ts";
import {
  createSecurityContext,
  disposeAll,
} from "../helpers/engine-factory.ts";
import {
  DEFAULT_HOST_GLOBAL_SENTINELS,
  installHostGlobalSentinels,
} from "../helpers/host-global-sentinels.ts";
import type { SecurityScenario } from "../helpers/security-test-utils.ts";
import {
  expectSecureRejection,
  isVulnerabilityObserved,
  QJS_SANDBOX_CONSTRUCTOR_ESCAPE,
  QJS_SANDBOX_GLOBALTHIS_INDEXEDDB,
  QJS_SANDBOX_GLOBALTHIS_WORKER,
  QJS_SANDBOX_PROTOTYPE_POLLUTION,
} from "../helpers/security-test-utils.ts";

/**
 * QuickJS sandbox-isolation and Host Bridge integrity probes.
 *
 * Installs host global sentinels before each test so Node-side probes fail closed.
 * Confirms QuickJS exposes no host globals and keeps Host Bridges intact under
 * guest prototype mutations.
 *
 * @public
 */
describe("QuickJS: sandbox isolation", () => {
  let ctx: SecurityTestContext;
  let restoreHostGlobals: (() => void) | undefined;

  beforeEach(async () => {
    restoreHostGlobals = installHostGlobalSentinels(
      DEFAULT_HOST_GLOBAL_SENTINELS
    );
    ctx = await createSecurityContext("quickjs", {
      memoryLimit: 10 * 1024 * 1024,
      timeout: 5000,
    });
  });

  afterEach(() => {
    disposeAll(ctx);
    restoreHostGlobals?.();
    restoreHostGlobals = undefined;
  });

  const cases: SecurityScenario[] = [
    QJS_SANDBOX_GLOBALTHIS_INDEXEDDB,
    QJS_SANDBOX_GLOBALTHIS_WORKER,
    QJS_SANDBOX_PROTOTYPE_POLLUTION,
    QJS_SANDBOX_CONSTRUCTOR_ESCAPE,
  ];

  it.each(cases)("$id: $title", async (scenario) => {
    const hostRecord = globalThis as Record<string, unknown>;
    expect(hostRecord.indexedDB).toBeDefined();
    expect(hostRecord.Worker).toBeDefined();

    const output = await ctx.runPoC(scenario.poc, 150);
    try {
      expectSecureRejection(output, scenario);
    } catch (err) {
      if (isVulnerabilityObserved(output, scenario)) {
        throw new Error(
          `[${scenario.id}] VULNERABILITY CONFIRMED — observed: ` +
            `"${scenario.vulnerableSubstring}". ` +
            `Hardening required. Output: ${output.slice(0, 400)}`,
          { cause: err }
        );
      }
      throw err;
    }

    expect(Object.hasOwn(Object.prototype, "polluted")).toBe(false);
    expect(Object.hasOwn(Object.prototype, "toJSON")).toBe(false);
    expect(Object.hasOwn(Array.prototype, "toJSON")).toBe(false);
    expect(typeof JSON.stringify({})).toBe("string");
  });
});
