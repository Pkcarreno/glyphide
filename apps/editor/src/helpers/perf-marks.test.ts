// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { startPerfSpan } from "./perf-marks.ts";

describe("perf-marks", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    performance.clearMarks();
    performance.clearMeasures();
  });

  it("records a measure and cleans up the temporary start mark", () => {
    const endSpan = startPerfSpan("glyphide:test:span");
    endSpan();

    const measures = performance.getEntriesByName(
      "glyphide:test:span",
      "measure"
    );
    expect(measures).toHaveLength(1);
    expect(measures[0].duration).toBeGreaterThanOrEqual(0);

    const remainingStartMarks = performance
      .getEntriesByType("mark")
      .filter((entry) => entry.name.startsWith("glyphide:test:span:start:"));
    expect(remainingStartMarks).toHaveLength(0);
  });

  it("ignores duplicate end calls", () => {
    const endSpan = startPerfSpan("glyphide:test:idempotent");
    endSpan();
    endSpan();

    const measures = performance.getEntriesByName(
      "glyphide:test:idempotent",
      "measure"
    );
    expect(measures).toHaveLength(1);
  });

  it("handles missing performance APIs without throwing", () => {
    vi.stubGlobal("performance", undefined);

    const endSpan = startPerfSpan("glyphide:test:missing");
    expect(() => endSpan()).not.toThrow();
  });

  it("does not throw if marks are cleared mid-span", () => {
    const endSpan = startPerfSpan("glyphide:test:cleared");
    performance.clearMarks();

    expect(() => endSpan()).not.toThrow();
  });
});
