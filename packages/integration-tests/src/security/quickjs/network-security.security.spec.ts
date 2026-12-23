import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import type { TestServer } from "../../shared/test-server.ts";
import { createTestServer } from "../../shared/test-server.ts";
import type { SecurityTestContext } from "../helpers/engine-factory.ts";
import {
  createSecurityContext,
  disposeAll,
} from "../helpers/engine-factory.ts";
import type { SecurityScenario } from "../helpers/security-test-utils.ts";
import {
  expectSecureRejection,
  injectTarget,
  isVulnerabilityObserved,
  QJS_NETWORK_FETCH_FILE,
  QJS_NETWORK_FETCH_LOCALHOST,
  QJS_NETWORK_FETCH_METADATA,
  QJS_NETWORK_FETCH_RFC1918,
  QJS_NETWORK_RESPONSE_BOMB,
  QJS_NETWORK_SENSITIVE_HEADERS,
} from "../helpers/security-test-utils.ts";

/**
 * QuickJS network security probes.
 *
 * Verifies that the `fetch` Host Bridge blocks dangerous targets
 * (loopback, RFC1918, cloud metadata, `file://`), strips sensitive
 * headers, and enforces the response byte cap independent of loopback
 * rejection.
 *
 * @public
 */
describe("QuickJS: network security", () => {
  let server: TestServer;
  let ctx: SecurityTestContext;

  beforeAll(async () => {
    server = createTestServer();
    await server.start();
  });

  beforeEach(async () => {
    ctx = await createSecurityContext("quickjs", {
      memoryLimit: 10 * 1024 * 1024,
      timeout: 10_000,
    });
  });

  afterEach(() => {
    disposeAll(ctx);
  });

  afterAll(async () => {
    await server.stop();
  });

  const localCases: SecurityScenario[] = [
    QJS_NETWORK_FETCH_LOCALHOST,
    QJS_NETWORK_FETCH_METADATA,
    QJS_NETWORK_FETCH_RFC1918,
    QJS_NETWORK_FETCH_FILE,
  ];

  it.each(localCases)("$id: $title", async (scenario) => {
    const output = await ctx.runPoC(
      injectTarget(scenario.poc, server.url),
      250
    );
    try {
      expectSecureRejection(output, scenario);
    } catch (err) {
      if (isVulnerabilityObserved(output, scenario)) {
        throw new Error(
          `[${scenario.id}] VULNERABILITY CONFIRMED — observed: ` +
            `"${scenario.vulnerableSubstring}" (engine did not block). ` +
            `Output: ${output.slice(0, 400)}`,
          { cause: err }
        );
      }
      throw err;
    }
  });

  it(`${QJS_NETWORK_SENSITIVE_HEADERS.id}: ${QJS_NETWORK_SENSITIVE_HEADERS.title}`, async () => {
    const poc: SecurityScenario = {
      ...QJS_NETWORK_SENSITIVE_HEADERS,
      poc: injectTarget(QJS_NETWORK_SENSITIVE_HEADERS.poc, server.url),
    };
    const defaultOutput = await ctx.runPoC(poc.poc, 300);
    expectSecureRejection(defaultOutput, poc);

    // Verify header stripping against the local echo server independent of loopback blocking.
    const localCtx = await createSecurityContext("quickjs", {
      allowPrivateNetwork: true,
      memoryLimit: 10 * 1024 * 1024,
      timeout: 10_000,
    });
    try {
      const localOutput = await localCtx.runPoC(poc.poc, 300);
      expect(localOutput).toContain("BLOCKED: sensitive headers stripped");
      expect(isVulnerabilityObserved(localOutput, poc)).toBe(false);
    } finally {
      disposeAll(localCtx);
    }
  });

  it(`${QJS_NETWORK_RESPONSE_BOMB.id}: ${QJS_NETWORK_RESPONSE_BOMB.title}`, async () => {
    const poc: SecurityScenario = {
      ...QJS_NETWORK_RESPONSE_BOMB,
      poc: injectTarget(QJS_NETWORK_RESPONSE_BOMB.poc, server.url),
    };
    const defaultOutput = await ctx.runPoC(poc.poc, 500);
    expectSecureRejection(defaultOutput, poc);

    // Verify response byte cap against the local 5 MB endpoint independent of loopback blocking.
    const localCtx = await createSecurityContext("quickjs", {
      allowPrivateNetwork: true,
      memoryLimit: 10 * 1024 * 1024,
      timeout: 10_000,
    });
    try {
      const localOutput = await localCtx.runPoC(poc.poc, 500);
      expectSecureRejection(localOutput, poc);
      expect(localOutput.toLowerCase()).toContain("size");
      expect(isVulnerabilityObserved(localOutput, poc)).toBe(false);
    } finally {
      disposeAll(localCtx);
    }
  });
});
