import { EngineOrchestrator } from "@glyphide/orchestrator";
import { createDirectTransport } from "@glyphide/orchestrator/transport";
import { QuickJSEngineAdapter } from "@glyphide/quickjs-engine/adapter";
import type { ConsoleToken } from "@glyphide/quickjs-engine/types";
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

interface CapturedOutput {
  data: unknown;
  type: string;
}

function getCommentLines(code: string): string {
  return code
    .split("\n")
    .filter((line) => LINE_COMMENT_REGEX.test(line))
    .join("\n");
}

function stripLineComments(code: string): string {
  return code
    .split("\n")
    .filter((line) => !LINE_COMMENT_REGEX.test(line))
    .join("\n");
}

function getTokens(entry: CapturedOutput | undefined): ConsoleToken[] {
  return Array.isArray(entry?.data) ? (entry.data as ConsoleToken[]) : [];
}

function findLogIndexByLabel(outputs: CapturedOutput[], label: string): number {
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

function containsToken(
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
        containsToken(element, predicate)
      );
    case "object":
      return Object.values(token.properties).some((value) =>
        containsToken(value, predicate)
      );
    case "map":
      return token.entries.some(
        ([key, value]) =>
          containsToken(key, predicate) || containsToken(value, predicate)
      );
    case "set":
      return token.elements.some((element) =>
        containsToken(element, predicate)
      );
    default:
      return false;
  }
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

  it("keeps the online fetch and AbortSignal.timeout example commented out", () => {
    const comments = getCommentLines(QUICKJS_DEFAULT_BUFFER_CODE);
    const activeCode = stripLineComments(QUICKJS_DEFAULT_BUFFER_CODE);

    expect(FETCH_CALL_REGEX.test(comments)).toBe(true);
    expect(ABORT_TIMEOUT_REGEX.test(comments)).toBe(true);
    expect(FETCH_CALL_REGEX.test(activeCode)).toBe(false);
  });

  it("covers console edge cases, timers, Web utilities, and offline HTTP APIs", () => {
    const activeCode = stripLineComments(QUICKJS_DEFAULT_BUFFER_CODE);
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
    const outputs: CapturedOutput[] = [];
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
        getTokens(outputs[circularIndex]).some((token) =>
          containsToken(token, (candidate) => candidate.type === "circular")
        )
      ).toBe(true);

      const collectionsIndex = findLogIndexByLabel(outputs, "Collections:");
      expect(collectionsIndex).toBeGreaterThanOrEqual(0);
      const collectionTokens = getTokens(outputs[collectionsIndex]);
      for (const expectedValue of ["NaN", "Infinity", "-Infinity"] as const) {
        expect(
          collectionTokens.some((token) =>
            containsToken(
              token,
              (candidate) =>
                candidate.type === "number" && candidate.value === expectedValue
            )
          )
        ).toBe(true);
      }

      const datesIndex = findLogIndexByLabel(outputs, "Regex & Dates:");
      expect(datesIndex).toBeGreaterThanOrEqual(0);
      expect(
        getTokens(outputs[datesIndex]).some((token) =>
          containsToken(
            token,
            (candidate) =>
              candidate.type === "date" && candidate.value === "Invalid Date"
          )
        )
      ).toBe(true);

      const dirEntry = outputs.find(
        (entry) =>
          entry.type === "log" &&
          getObjectProperties(getTokens(entry)[0]).note?.type === "string"
      );
      expect(getObjectProperties(getTokens(dirEntry)[0]).note).toEqual({
        type: "string",
        value: "console.dir(%s) skips string formatting",
      });

      const urlProps = getObjectProperties(
        getTokens(outputs[findLogIndexByLabel(outputs, "URL:")])[1]
      );
      expect(urlProps.href).toEqual({
        type: "string",
        value: "https://glyphide.com/docs?lang=js&tab=apis",
      });
      expect(urlProps.tab).toEqual({ type: "string", value: "apis" });
      expect(urlProps.canParseValid).toEqual({ type: "boolean", value: true });
      expect(urlProps.canParseInvalid).toEqual({
        type: "boolean",
        value: false,
      });

      const textCodecProps = getObjectProperties(
        getTokens(outputs[findLogIndexByLabel(outputs, "Text codec:")])[1]
      );
      expect(textCodecProps.decoded).toEqual({
        type: "string",
        value: "Glyphide 🚀",
      });
      expect(textCodecProps.bytes).toMatchObject({
        length: 13,
        type: "array",
      });

      const base64Props = getObjectProperties(
        getTokens(outputs[findLogIndexByLabel(outputs, "Base64:")])[1]
      );
      expect(base64Props.encoded).toEqual({
        type: "string",
        value: "R2x5cGhpZGU=",
      });
      expect(base64Props.decoded).toEqual({
        type: "string",
        value: "Glyphide",
      });

      const [, perfToken] = getTokens(
        outputs[findLogIndexByLabel(outputs, "performance.now() (ms):")]
      );
      expect(perfToken).toMatchObject({
        type: "number",
        value: expect.any(Number),
      });
      expect(
        perfToken?.type === "number" &&
          typeof perfToken.value === "number" &&
          perfToken.value >= 0
      ).toBe(true);

      const cryptoProps = getObjectProperties(
        getTokens(outputs[findLogIndexByLabel(outputs, "Crypto:")])[1]
      );
      expect(cryptoProps.uuid).toEqual({
        type: "string",
        value: expect.stringMatching(UUID_V4_REGEX),
      });
      expect(cryptoProps.bytes).toMatchObject({
        length: 4,
        type: "array",
      });

      const cloneProps = getObjectProperties(
        getTokens(outputs[findLogIndexByLabel(outputs, "structuredClone:")])[1]
      );
      expect(cloneProps.originalId).toEqual({ type: "string", value: "A" });
      expect(cloneProps.cloneId).toEqual({
        type: "string",
        value: "A-clone",
      });
      expect(cloneProps.preservesCycle).toEqual({
        type: "boolean",
        value: true,
      });

      const headersProps = getObjectProperties(
        getTokens(outputs[findLogIndexByLabel(outputs, "Headers:")])[1]
      );
      expect(headersProps["content-type"]).toEqual({
        type: "string",
        value: "application/json",
      });
      expect(headersProps["x-demo"]).toEqual({
        type: "string",
        value: "offline",
      });

      const responseProps = getObjectProperties(
        getTokens(outputs[findLogIndexByLabel(outputs, "Response:")])[1]
      );
      expect(responseProps.ok).toEqual({ type: "boolean", value: true });
      expect(responseProps.status).toEqual({ type: "number", value: 200 });
      expect(responseProps.contentType).toEqual({
        type: "string",
        value: "application/json",
      });

      const abortProps = getObjectProperties(
        getTokens(outputs[findLogIndexByLabel(outputs, "AbortSignal:")])[1]
      );
      expect(abortProps.aborted).toEqual({ type: "boolean", value: true });
      expect(abortProps.reason).toEqual({
        type: "string",
        value: "demo-canceled",
      });

      const responseJsonIndex = findLogIndexByLabel(outputs, "Response JSON:");
      expect(responseJsonIndex).toBeGreaterThanOrEqual(0);
      expect(
        getObjectProperties(getTokens(outputs[responseJsonIndex])[1]).status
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
        getTokens(entry).some((token) =>
          containsToken(
            token,
            (candidate) =>
              candidate.type === "string" &&
              candidate.value.includes("Canceled timer")
          )
        )
      );
      expect(hasCanceledTimer).toBe(false);
    } finally {
      fetchSpy.mockRestore();
      orchestrator.terminate();
    }
  });
});
