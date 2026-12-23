import { EngineOrchestrator } from "@glyphide/orchestrator";
import { createDirectTransport } from "@glyphide/orchestrator/transport";
import { QuickJSEngineAdapter } from "@glyphide/quickjs-engine/adapter";
import type { ConsoleToken } from "@glyphide/quickjs-engine/types";
import type { EngineOutputPayload } from "@glyphide/rpc-protocol/types";
import { buildCurrentUrl } from "@glyphide/url-migration/build-url";
import { describe, expect, it, vi } from "vitest";
import { QUICKJS_DEFAULT_BUFFER_CODE } from "./quickjs-default-buffer-code.ts";

const THROWS_ERROR_REGEX = /throw\s+new\s+Error/u;
const LARGE_LOOP_REGEX = /index\s*<\s*(?:100000|1000000|5000000)\b/u;
const USES_PROXY_REGEX = /new\s+Proxy\b/u;
const LINE_COMMENT_REGEX = /^\s*\/\//u;
const FETCH_CALL_REGEX = /\bfetch\s*\(/u;
const ABORT_TIMEOUT_REGEX = /AbortSignal\.timeout\s*\(/u;
const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function filterLinesByComment(
  code: string,
  shouldKeepComments: boolean
): string {
  return code
    .split("\n")
    .filter((line) => LINE_COMMENT_REGEX.test(line) === shouldKeepComments)
    .join("\n");
}

function getTokens(entry: EngineOutputPayload | undefined): ConsoleToken[] {
  return Array.isArray(entry?.data) ? (entry.data as ConsoleToken[]) : [];
}

function findLogIndexByLabel(
  outputs: EngineOutputPayload[],
  label: string
): number {
  return outputs.findIndex((entry) => {
    if (entry.type !== "log") {
      return false;
    }
    const [first] = getTokens(entry);
    return first?.type === "string" && first.value === label;
  });
}

function getObjectProperties(
  token: ConsoleToken | undefined
): Record<string, ConsoleToken | undefined> {
  return token?.type === "object" ? token.properties : {};
}

function getLoggedObjectProperties(
  outputs: EngineOutputPayload[],
  label: string
): Record<string, ConsoleToken | undefined> {
  const [, payloadToken] = getTokens(
    outputs[findLogIndexByLabel(outputs, label)]
  );
  return getObjectProperties(payloadToken);
}

function hasMatchingToken(
  token: ConsoleToken | undefined,
  predicate: (candidate: ConsoleToken) => boolean
): boolean {
  if (!token) {
    return false;
  }
  if (predicate(token)) {
    return true;
  }
  switch (token.type) {
    case "array":
      return token.elements.some((element) =>
        hasMatchingToken(element, predicate)
      );
    case "object":
      return Object.values(token.properties).some((value) =>
        hasMatchingToken(value, predicate)
      );
    case "map":
      return token.entries.some(
        ([key, value]) =>
          hasMatchingToken(key, predicate) || hasMatchingToken(value, predicate)
      );
    case "set":
      return token.elements.some((element) =>
        hasMatchingToken(element, predicate)
      );
    default:
      return false;
  }
}

function hasTokenInList(
  tokens: ConsoleToken[],
  predicate: (candidate: ConsoleToken) => boolean
): boolean {
  return tokens.some((token) => hasMatchingToken(token, predicate));
}

function isNonFiniteNumberToken(
  expectedValue: "NaN" | "Infinity" | "-Infinity"
): (candidate: ConsoleToken) => boolean {
  return (candidate) =>
    candidate.type === "number" && candidate.value === expectedValue;
}

describe("QUICKJS_DEFAULT_BUFFER_CODE", () => {
  it("is a non-empty string", () => {
    expect(typeof QUICKJS_DEFAULT_BUFFER_CODE).toBe("string");
    expect(QUICKJS_DEFAULT_BUFFER_CODE.trim().length).toBeGreaterThan(0);
  });

  it("preserves existing console invariants and URL length budget", () => {
    expect(QUICKJS_DEFAULT_BUFFER_CODE).toContain("console.log");
    expect(QUICKJS_DEFAULT_BUFFER_CODE).toContain('"Circular Object:"');
    expect(THROWS_ERROR_REGEX.test(QUICKJS_DEFAULT_BUFFER_CODE)).toBe(false);
    expect(LARGE_LOOP_REGEX.test(QUICKJS_DEFAULT_BUFFER_CODE)).toBe(false);
    expect(USES_PROXY_REGEX.test(QUICKJS_DEFAULT_BUFFER_CODE)).toBe(false);

    const { url, warning } = buildCurrentUrl({
      code: QUICKJS_DEFAULT_BUFFER_CODE,
      engine: "quickjs",
      language: "javascript",
      name: "Untitled",
    });
    expect(warning).toBeNull();
    expect(url.length).toBeLessThan(8000);
  });

  it("keeps the online fetch and AbortSignal.timeout example disabled in comments", () => {
    const commentText = filterLinesByComment(QUICKJS_DEFAULT_BUFFER_CODE, true);
    const activeCode = filterLinesByComment(QUICKJS_DEFAULT_BUFFER_CODE, false);

    expect(FETCH_CALL_REGEX.test(commentText)).toBe(true);
    expect(ABORT_TIMEOUT_REGEX.test(commentText)).toBe(true);
    expect(FETCH_CALL_REGEX.test(activeCode)).toBe(false);
  });

  it("covers console edge cases, timers, Web utilities, and offline HTTP APIs", () => {
    const activeCode = filterLinesByComment(QUICKJS_DEFAULT_BUFFER_CODE, false);
    const requiredSnippets = [
      "console.dir(",
      'new Date("invalid")',
      "NaN",
      "Infinity",
      "-Infinity",
      "queueMicrotask(",
      "setTimeout(",
      "clearTimeout(",
      "setInterval(",
      "clearInterval(",
      "new URL(",
      "URLSearchParams",
      "URL.canParse(",
      "new TextEncoder(",
      "new TextDecoder(",
      "btoa(",
      "atob(",
      "performance.now(",
      "crypto.randomUUID(",
      "crypto.getRandomValues(",
      "structuredClone(",
      "new Headers(",
      "new Response(",
      "new AbortController(",
      "AbortSignal",
    ];

    for (const snippet of requiredSnippets) {
      expect(activeCode).toContain(snippet);
    }
  });

  it("executes cleanly through QuickJSEngineAdapter with expected sync and async output", async () => {
    const outputs: EngineOutputPayload[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const orchestrator = new EngineOrchestrator({
      createWorker: () => createDirectTransport(new QuickJSEngineAdapter()),
      events: {
        onOutput: (payload) => {
          outputs.push({ data: payload.data, type: payload.type });
        },
      },
    });

    try {
      await orchestrator.init();
      await orchestrator.run(QUICKJS_DEFAULT_BUFFER_CODE);

      expect(fetchSpy).not.toHaveBeenCalled();

      const errorEntries = outputs.filter((entry) => entry.type === "error");
      expect(errorEntries).toEqual([
        {
          data: [{ type: "string", value: "Simulated network failure" }],
          type: "error",
        },
      ]);

      const circularIndex = findLogIndexByLabel(outputs, "Circular Object:");
      expect(circularIndex).toBeGreaterThanOrEqual(0);
      expect(
        hasTokenInList(
          getTokens(outputs[circularIndex]),
          (candidate) => candidate.type === "circular"
        )
      ).toBe(true);

      const collectionsIndex = findLogIndexByLabel(outputs, "Collections:");
      expect(collectionsIndex).toBeGreaterThanOrEqual(0);
      const [, mapToken, setToken, nonFiniteObjectToken] = getTokens(
        outputs[collectionsIndex]
      );
      expect(mapToken?.type).toBe("map");
      expect(setToken?.type).toBe("set");
      expect(nonFiniteObjectToken?.type).toBe("object");
      for (const expectedValue of ["NaN", "Infinity", "-Infinity"] as const) {
        const matcher = isNonFiniteNumberToken(expectedValue);
        expect(hasMatchingToken(mapToken, matcher)).toBe(true);
        expect(hasMatchingToken(nonFiniteObjectToken, matcher)).toBe(true);
      }
      expect(hasMatchingToken(setToken, isNonFiniteNumberToken("NaN"))).toBe(
        true
      );
      expect(
        hasMatchingToken(setToken, isNonFiniteNumberToken("Infinity"))
      ).toBe(true);

      const datesIndex = findLogIndexByLabel(outputs, "Regex & Dates:");
      expect(datesIndex).toBeGreaterThanOrEqual(0);
      expect(
        hasTokenInList(
          getTokens(outputs[datesIndex]),
          (candidate) =>
            candidate.type === "date" && candidate.value === "Invalid Date"
        )
      ).toBe(true);

      const dirIndex = findLogIndexByLabel(
        outputs,
        "literal %s stays unformatted"
      );
      expect(dirIndex).toBeGreaterThanOrEqual(0);
      expect(getTokens(outputs[dirIndex])).toEqual([
        { type: "string", value: "literal %s stays unformatted" },
      ]);

      const urlProperties = getLoggedObjectProperties(outputs, "URL:");
      expect(urlProperties.updatedFromParameters).toEqual({
        type: "string",
        value: "https://glyphide.com/docs?lang=js&tab=apis",
      });
      expect(urlProperties.href).toEqual({
        type: "string",
        value: "https://glyphide.com/docs?lang=js&tab=web",
      });
      expect(urlProperties.search).toEqual({
        type: "string",
        value: "?lang=js&tab=web",
      });
      expect(urlProperties.tab).toEqual({ type: "string", value: "web" });
      expect(urlProperties.parsedTab).toEqual({ type: "string", value: "web" });
      expect(urlProperties.canParseValid).toEqual({
        type: "boolean",
        value: true,
      });
      expect(urlProperties.canParseInvalid).toEqual({
        type: "boolean",
        value: false,
      });

      const textCodecProperties = getLoggedObjectProperties(
        outputs,
        "Text codec:"
      );
      expect(textCodecProperties.decoded).toEqual({
        type: "string",
        value: "Glyphide 🚀",
      });
      expect(textCodecProperties.bytes).toMatchObject({
        length: 13,
        type: "array",
      });

      const base64Properties = getLoggedObjectProperties(outputs, "Base64:");
      expect(base64Properties.encoded).toEqual({
        type: "string",
        value: "R2x5cGhpZGU=",
      });
      expect(base64Properties.decoded).toEqual({
        type: "string",
        value: "Glyphide",
      });

      const [, performanceToken] = getTokens(
        outputs[findLogIndexByLabel(outputs, "performance.now() (ms):")]
      );
      expect(performanceToken).toMatchObject({
        type: "number",
        value: expect.any(Number),
      });
      expect(
        performanceToken?.type === "number" &&
          typeof performanceToken.value === "number" &&
          performanceToken.value >= 0
      ).toBe(true);

      const cryptoProperties = getLoggedObjectProperties(outputs, "Crypto:");
      expect(cryptoProperties.uuid).toEqual({
        type: "string",
        value: expect.stringMatching(UUID_V4_REGEX),
      });
      expect(cryptoProperties.bytes).toMatchObject({
        length: 4,
        type: "array",
      });

      const cloneProperties = getLoggedObjectProperties(
        outputs,
        "structuredClone:"
      );
      expect(cloneProperties.originalId).toEqual({
        type: "string",
        value: "A",
      });
      expect(cloneProperties.cloneId).toEqual({
        type: "string",
        value: "A-clone",
      });
      expect(cloneProperties.preservesCycle).toEqual({
        type: "boolean",
        value: true,
      });

      const headersProperties = getLoggedObjectProperties(outputs, "Headers:");
      expect(headersProperties["content-type"]).toEqual({
        type: "string",
        value: "application/json",
      });
      expect(headersProperties["x-demo"]).toEqual({
        type: "string",
        value: "offline",
      });

      const responseProperties = getLoggedObjectProperties(
        outputs,
        "Response:"
      );
      expect(responseProperties.ok).toEqual({ type: "boolean", value: true });
      expect(responseProperties.status).toEqual({ type: "number", value: 200 });
      expect(responseProperties.contentType).toEqual({
        type: "string",
        value: "application/json",
      });

      const abortProperties = getLoggedObjectProperties(
        outputs,
        "AbortSignal:"
      );
      expect(abortProperties.aborted).toEqual({ type: "boolean", value: true });
      expect(abortProperties.reason).toEqual({
        type: "string",
        value: "demo-canceled",
      });

      const responseJsonIndex = findLogIndexByLabel(outputs, "Response JSON:");
      expect(responseJsonIndex).toBeGreaterThanOrEqual(0);
      expect(
        getLoggedObjectProperties(outputs, "Response JSON:").status
      ).toEqual({
        type: "string",
        value: "offline-ok",
      });

      const microtaskIndex = findLogIndexByLabel(outputs, "Microtask:");
      expect(microtaskIndex).toBeGreaterThanOrEqual(0);
      expect(getTokens(outputs[microtaskIndex])[1]).toEqual({
        type: "string",
        value: "runs before timers",
      });

      const timeoutIndex = findLogIndexByLabel(outputs, "setTimeout:");
      expect(timeoutIndex).toBeGreaterThanOrEqual(0);
      expect(getTokens(outputs[timeoutIndex]).slice(1)).toEqual([
        { type: "string", value: "extra-arg" },
        { type: "string", value: "10ms" },
      ]);

      const intervalEntries = outputs
        .map((entry, index) => ({ entry, index }))
        .filter(({ entry }) => {
          const [first] = getTokens(entry);
          return (
            first?.type === "string" && first.value === "setInterval tick:"
          );
        });
      expect(intervalEntries).toHaveLength(2);
      expect(getTokens(intervalEntries[0]?.entry)[1]).toEqual({
        type: "number",
        value: 1,
      });
      expect(getTokens(intervalEntries[1]?.entry)[1]).toEqual({
        type: "number",
        value: 2,
      });

      expect(microtaskIndex).toBeLessThan(timeoutIndex);
      expect(microtaskIndex).toBeLessThan(intervalEntries[0]?.index ?? -1);

      const hasCanceledTimer = outputs.some((entry) =>
        hasTokenInList(
          getTokens(entry),
          (candidate) =>
            candidate.type === "string" &&
            candidate.value.includes("Canceled timer")
        )
      );
      expect(hasCanceledTimer).toBe(false);
    } finally {
      fetchSpy.mockRestore();
      orchestrator.terminate();
    }
  });
});
