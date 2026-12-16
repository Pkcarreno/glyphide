import { buildCurrentUrl } from "@glyphide/url-migration/build-url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBrowserUrlPersistenceAdapter } from "./url-persistence.ts";

const PLUS_GLOBAL_REGEX = /\+/gu;
const SLASH_GLOBAL_REGEX = /\//gu;
const TRAILING_EQUALS_REGEX = /[=]+$/u;

describe("createBrowserUrlPersistenceAdapter", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "http://localhost:3000/");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("load", () => {
    it("returns null when the address bar has no query parameters or hash", () => {
      window.history.replaceState(null, "", "http://localhost:3000/");
      const adapter = createBrowserUrlPersistenceAdapter();

      expect(adapter.load()).toBeNull();
    });

    it("loads and parses a canonical state from a v3 share URL", () => {
      const canonical = {
        code: 'console.log("hello")',
        engine: "quickjs",
        language: "javascript",
        name: "test_project",
      };
      const built = buildCurrentUrl(canonical, "http://localhost:3000/");
      window.history.replaceState(null, "", built.url);

      const adapter = createBrowserUrlPersistenceAdapter();
      const loaded = adapter.load();

      expect(loaded).toEqual(canonical);
    });

    it("transparently migrates legacy v1 hash URLs and updates the address bar to v3", () => {
      // v1 format uses #code=<base64url(JSON.stringify(JSON.stringify({ state: { code, title } })))>
      const stateObj = { state: { code: "const x = 42;", title: "legacy" } };
      const doubleJson = JSON.stringify(JSON.stringify(stateObj));
      const base64 = btoa(doubleJson)
        .replace(PLUS_GLOBAL_REGEX, "-")
        .replace(SLASH_GLOBAL_REGEX, "_")
        .replace(TRAILING_EQUALS_REGEX, "");
      window.history.replaceState(
        null,
        "",
        `http://localhost:3000/#code=${base64}`
      );

      const adapter = createBrowserUrlPersistenceAdapter();
      const loaded = adapter.load();

      expect(loaded?.code).toBe("const x = 42;");
      expect(loaded?.name).toBe("legacy");
      expect(loaded?.engine).toBe("quickjs");
      // Address bar should now have query params, not hash
      expect(window.location.hash).toBe("");
      expect(window.location.search).toContain("code=");
    });

    it("synthesizes partial canonical state when query params contain engine or name without code", () => {
      window.history.replaceState(
        null,
        "",
        "http://localhost:3000/?engine=micropython&name=my_script"
      );
      const adapter = createBrowserUrlPersistenceAdapter();
      const loaded = adapter.load();

      expect(loaded).toEqual({
        code: "",
        engine: "micropython",
        language: "python",
        name: "my_script",
      });
    });

    it("synthesizes partial canonical state with compound engine:language string", () => {
      window.history.replaceState(
        null,
        "",
        "http://localhost:3000/?engine=micropython:python"
      );
      const adapter = createBrowserUrlPersistenceAdapter();
      const loaded = adapter.load();

      expect(loaded).toEqual({
        code: "",
        engine: "micropython",
        language: "python",
        name: "",
      });
    });
  });

  describe("save", () => {
    it("serializes canonical state and updates the address bar, returning isShareable: true", () => {
      const adapter = createBrowserUrlPersistenceAdapter();
      const state = {
        code: 'console.log("persisted")',
        engine: "quickjs",
        language: "javascript",
        name: "test_save",
      };

      const result = adapter.save(state);

      expect(result.isShareable).toBe(true);
      expect(window.location.search).toContain("code=");
      expect(window.location.search).toContain("engine=");
      expect(window.location.search).toContain("name=");

      const loaded = adapter.load();
      expect(loaded).toEqual(state);
    });

    it("clears URL query and returns isShareable: false when serialized length exceeds limit", () => {
      const warnSpy = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);
      const adapter = createBrowserUrlPersistenceAdapter();
      // Generate high-entropy string to exceed 8000 characters when compressed
      let massiveCode = "";
      for (let i = 0; i < 2000; i += 1) {
        massiveCode += `${Math.random().toString(36)}-`;
      }
      const state = {
        code: massiveCode,
        engine: "quickjs",
        language: "javascript",
        name: "overflow",
      };

      const result = adapter.save(state);

      expect(result.isShareable).toBe(false);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("URL exceeds 8000 characters")
      );
      // Query parameters must be stripped to prevent broken state
      expect(window.location.search).toBe("");
    });
  });

  describe("clear", () => {
    it("removes all query parameters from the address bar", () => {
      window.history.replaceState(
        null,
        "",
        "http://localhost:3000/?code=123&name=foo"
      );
      const adapter = createBrowserUrlPersistenceAdapter();

      adapter.clear();

      expect(window.location.search).toBe("");
      expect(window.location.pathname).toBe("/");
    });

    it("skips replaceState when address bar already matches base URL", () => {
      window.history.replaceState(null, "", "http://localhost:3000/");
      const replaceStateSpy = vi.spyOn(window.history, "replaceState");
      const adapter = createBrowserUrlPersistenceAdapter();

      adapter.clear();

      expect(replaceStateSpy).not.toHaveBeenCalled();
    });

    it("swallows SecurityError from replaceState when clearing", () => {
      window.history.replaceState(
        null,
        "",
        "http://localhost:3000/?code=123&name=foo"
      );
      vi.spyOn(window.history, "replaceState").mockImplementation(() => {
        throw new DOMException(
          "Attempt to use history.replaceState() more than 100 times per 30 seconds",
          "SecurityError"
        );
      });
      const adapter = createBrowserUrlPersistenceAdapter();

      expect(() => adapter.clear()).not.toThrow();
    });
  });

  describe("history throttling and redundancy guards", () => {
    it("skips replaceState when save target URL already matches window.location.href", () => {
      const state = {
        code: 'console.log("same")',
        engine: "quickjs",
        language: "javascript",
        name: "same_project",
      };
      const built = buildCurrentUrl(state, "http://localhost:3000/");
      window.history.replaceState(null, "", built.url);
      const replaceStateSpy = vi.spyOn(window.history, "replaceState");
      const adapter = createBrowserUrlPersistenceAdapter();

      const result = adapter.save(state);

      expect(result).toEqual({ isPersisted: true, isShareable: true });
      expect(replaceStateSpy).not.toHaveBeenCalled();
    });

    it("swallows SecurityError during shareable save and returns isPersisted: false with isShareable: true", () => {
      vi.spyOn(window.history, "replaceState").mockImplementation(() => {
        throw new DOMException("Rate limited", "SecurityError");
      });
      const adapter = createBrowserUrlPersistenceAdapter();

      const result = adapter.save({
        code: 'console.log("throttled")',
        engine: "quickjs",
        language: "javascript",
        name: "throttled",
      });

      expect(result).toEqual({ isPersisted: false, isShareable: true });
    });

    it("swallows SecurityError during over-limit save and returns isPersisted: false with isShareable: false", () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      window.history.replaceState(
        null,
        "",
        "http://localhost:3000/?code=previous"
      );
      vi.spyOn(window.history, "replaceState").mockImplementation(() => {
        throw new DOMException("Rate limited", "SecurityError");
      });
      const adapter = createBrowserUrlPersistenceAdapter();

      let massiveCode = "";
      for (let i = 0; i < 2000; i += 1) {
        massiveCode += `${Math.random().toString(36)}-`;
      }

      const result = adapter.save({
        code: massiveCode,
        engine: "quickjs",
        language: "javascript",
        name: "overflow",
      });

      expect(result).toEqual({ isPersisted: false, isShareable: false });
    });

    it("rethrows non-SecurityError exceptions from replaceState", () => {
      vi.spyOn(window.history, "replaceState").mockImplementation(() => {
        throw new TypeError("Unexpected failure");
      });
      const adapter = createBrowserUrlPersistenceAdapter();

      expect(() =>
        adapter.save({
          code: 'console.log("fail")',
          engine: "quickjs",
          language: "javascript",
          name: "fail",
        })
      ).toThrow(TypeError);
    });
  });
});
