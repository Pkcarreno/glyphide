import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SecurityTestContext } from "../helpers/engine-factory.ts";
import {
  createSecurityContext,
  disposeAll,
} from "../helpers/engine-factory.ts";
import { installHostGlobalSentinels } from "../helpers/host-global-sentinels.ts";
import type { SecurityScenario } from "../helpers/security-test-utils.ts";
import {
  expectSecureRejection,
  isVulnerabilityObserved,
  MP_SANDBOX_GLOBALTHIS_INDEXEDDB,
  MP_SANDBOX_GLOBALTHIS_LOCALSTORAGE,
  MP_SANDBOX_GLOBALTHIS_WORKER,
  MP_SANDBOX_GLOBALTHIS_XHR,
  MP_SANDBOX_IMPORT_JS_EXFIL,
  MP_SANDBOX_JSFFI_ESCAPE,
} from "../helpers/security-test-utils.ts";

const SENTINEL_HOST_GLOBALS = [
  "caches",
  "indexedDB",
  "localStorage",
  "BroadcastChannel",
  "navigator",
  "Worker",
  "XMLHttpRequest",
  "postMessage",
  "onmessage",
] as const;

/**
 * MicroPython sandbox isolation probes.
 *
 * Installs sentinel properties on host `globalThis` before each test so Node-side
 * probes cannot pass as false greens. Every host global lookup through `import js`
 * and `import jsffi` must fail closed and `dir(js)` must return an empty list.
 *
 * @public
 */
describe("MicroPython: sandbox isolation", () => {
  let ctx: SecurityTestContext;
  let restoreHostGlobals: (() => void) | undefined;

  beforeEach(async () => {
    restoreHostGlobals = installHostGlobalSentinels(SENTINEL_HOST_GLOBALS);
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

  const cases: SecurityScenario[] = [
    MP_SANDBOX_GLOBALTHIS_INDEXEDDB,
    MP_SANDBOX_GLOBALTHIS_LOCALSTORAGE,
    MP_SANDBOX_GLOBALTHIS_WORKER,
    MP_SANDBOX_IMPORT_JS_EXFIL,
    MP_SANDBOX_GLOBALTHIS_XHR,
    MP_SANDBOX_JSFFI_ESCAPE,
  ];

  it.each(cases)("$id: $title", async (scenario) => {
    const hostRecord = globalThis as Record<string, unknown>;
    expect(hostRecord.indexedDB).toBeDefined();
    expect(hostRecord.XMLHttpRequest).toBeDefined();

    const output = await ctx.runPoC(scenario.poc, 50);

    try {
      expectSecureRejection(output, scenario);
    } catch (err) {
      if (isVulnerabilityObserved(output, scenario)) {
        throw new Error(
          `[${scenario.id}] VULNERABILITY CONFIRMED — observed: ` +
            `"${scenario.vulnerableSubstring}". ` +
            `Hardening required. Captured output: ${output.slice(0, 400)}`,
          { cause: err }
        );
      }
      throw err;
    }
  });
});
