// @vitest-environment node
import type { CanonicalState } from "@glyphide/url-migration/types";
import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEngineRegistry } from "../engine/registry.ts";
import type { EngineRegistry } from "../engine/types.ts";
import type { UrlPersistencePort } from "../ports/url-persistence.ts";
import type { WorkspaceSession, WorkspaceSessionDeps } from "./session.ts";
import {
  createWorkspaceSession as baseCreateWorkspaceSession,
  URL_PERSISTENCE_DEBOUNCE_MS,
} from "./session.ts";

function createWorkspaceSession(deps: WorkspaceSessionDeps): WorkspaceSession {
  const session = baseCreateWorkspaceSession(deps);
  return new Proxy(session, {
    get(target, prop, receiver) {
      const val = Reflect.get(target, prop, receiver);
      if (typeof val === "function") {
        return (...args: unknown[]) => {
          const res = val.apply(target, args);
          flush();
          return res;
        };
      }
      return val;
    },
  });
}

function createMockUrlPersistence(
  initialState: CanonicalState | null = null
): UrlPersistencePort & {
  savedHistory: CanonicalState[];
} {
  let current: CanonicalState | null = initialState;
  const savedHistory: CanonicalState[] = [];
  return {
    clear: vi.fn(() => {
      current = null;
    }),
    load: vi.fn(() => current),
    save: vi.fn((state: CanonicalState) => {
      current = state;
      savedHistory.push(state);
      return { isShareable: true };
    }),
    savedHistory,
  };
}

describe("WorkspaceSession", () => {
  let engineRegistry: ReturnType<typeof createEngineRegistry>;
  let isDefaultCodeEnabled: () => boolean;

  beforeEach(() => {
    engineRegistry = createEngineRegistry();
    isDefaultCodeEnabled = () => true;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("initialization", () => {
    it("initializes with default values when URL state is empty and default code is enabled", () => {
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      expect(session.projectName()).toBe("untitled_project");
      expect(session.displayName()).toBe("Untitled");
      expect(session.isUrlShareable()).toBe(true);
      expect(session.activeEngineId()).toBe("quickjs");
      expect(session.activeLanguage()).toBe("javascript");
      expect(session.isTrustRequired()).toBe(false);
      expect(session.sharedCode()).toBeNull();
      expect(session.isShowingDefaultCode()).toBe(true);
      expect(session.code()).toContain("Welcome to Glyphide");
      expect(session.cursorPosition()).toEqual({
        column: 1,
        line: 1,
        selectionLength: 0,
        selectionLines: 0,
      });
      // URL must not be touched on initial paint
      expect(urlPersistence.save).not.toHaveBeenCalled();
      expect(urlPersistence.clear).not.toHaveBeenCalled();
    });

    it("initializes with empty code when isDefaultCodeEnabled is false", () => {
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled: () => false,
        urlPersistence,
      });

      expect(session.code()).toBe("");
      expect(session.isShowingDefaultCode()).toBe(false);
      expect(urlPersistence.save).not.toHaveBeenCalled();
    });

    it("initializes from URL parameters when present", () => {
      const urlPersistence = createMockUrlPersistence({
        code: "console.log('from url');",
        engine: "quickjs",
        language: "javascript",
        name: "my_script",
      });
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      expect(session.projectName()).toBe("my_script");
      expect(session.displayName()).toBe("my_script");
      expect(session.code()).toBe("console.log('from url');");
      expect(session.activeEngineId()).toBe("quickjs");
      expect(session.activeLanguage()).toBe("javascript");
      expect(session.isTrustRequired()).toBe(true);
      expect(session.sharedCode()).toBe("console.log('from url');");
      // Shared code is user-owned, so pristine default code flag must be false
      expect(session.isShowingDefaultCode()).toBe(false);
    });

    it("falls back to default engine when URL contains unknown engine", () => {
      const urlPersistence = createMockUrlPersistence({
        code: "",
        engine: "unknown_engine",
        language: "",
        name: "",
      });
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      expect(session.activeEngineId()).toBe("quickjs");
    });
  });

  describe("code updates", () => {
    it("updates code and clears pristine flag immediately while deferring URL persistence until debounce expires", () => {
      vi.useFakeTimers();
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.setCode("const x = 42;");

      expect(session.code()).toBe("const x = 42;");
      expect(session.isShowingDefaultCode()).toBe(false);
      expect(urlPersistence.save).not.toHaveBeenCalled();

      vi.advanceTimersByTime(URL_PERSISTENCE_DEBOUNCE_MS - 1);
      expect(urlPersistence.save).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(urlPersistence.save).toHaveBeenCalledTimes(1);
      expect(urlPersistence.save).toHaveBeenCalledWith({
        code: "const x = 42;",
        engine: "quickjs",
        language: "javascript",
        name: "",
      });
    });

    it("coalesces rapid setCode bursts into a single URL persistence call with the final buffer", () => {
      vi.useFakeTimers();
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.setCode("const a = 1;");
      vi.advanceTimersByTime(100);
      session.setCode("const a = 12;");
      vi.advanceTimersByTime(100);
      session.setCode("const a = 123;");

      expect(urlPersistence.save).not.toHaveBeenCalled();

      vi.advanceTimersByTime(URL_PERSISTENCE_DEBOUNCE_MS);
      expect(urlPersistence.save).toHaveBeenCalledTimes(1);
      expect(urlPersistence.save).toHaveBeenCalledWith({
        code: "const a = 123;",
        engine: "quickjs",
        language: "javascript",
        name: "",
      });
    });

    it("flushUrlPersistence commits pending changes immediately and prevents duplicate timer write", () => {
      vi.useFakeTimers();
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.flushUrlPersistence();
      expect(urlPersistence.save).not.toHaveBeenCalled();
      expect(urlPersistence.clear).not.toHaveBeenCalled();

      session.setCode("const flushed = true;");
      expect(urlPersistence.save).not.toHaveBeenCalled();

      session.flushUrlPersistence();
      expect(urlPersistence.save).toHaveBeenCalledTimes(1);
      expect(urlPersistence.save).toHaveBeenCalledWith({
        code: "const flushed = true;",
        engine: "quickjs",
        language: "javascript",
        name: "",
      });

      vi.advanceTimersByTime(URL_PERSISTENCE_DEBOUNCE_MS);
      expect(urlPersistence.save).toHaveBeenCalledTimes(1);
    });

    it("flushUrlPersistence reads latest synchronous state when called in the same tick before Solid flush", () => {
      const urlPersistence = createMockUrlPersistence(null);
      const session = baseCreateWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.setCode("const immediate = 1;");
      session.flushUrlPersistence();

      expect(urlPersistence.save).toHaveBeenCalledTimes(1);
      expect(urlPersistence.save).toHaveBeenCalledWith({
        code: "const immediate = 1;",
        engine: "quickjs",
        language: "javascript",
        name: "",
      });
      session.dispose();
    });

    it("reschedules URL persistence when save returns isPersisted: false and succeeds on retry", () => {
      vi.useFakeTimers();
      const urlPersistence = createMockUrlPersistence(null);
      vi.mocked(urlPersistence.save)
        .mockReturnValueOnce({ isPersisted: false, isShareable: true })
        .mockReturnValueOnce({ isPersisted: true, isShareable: true });

      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.setCode("const retryMe = 1;");
      vi.advanceTimersByTime(URL_PERSISTENCE_DEBOUNCE_MS);
      expect(urlPersistence.save).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(URL_PERSISTENCE_DEBOUNCE_MS);
      expect(urlPersistence.save).toHaveBeenCalledTimes(2);
      expect(urlPersistence.save).toHaveBeenLastCalledWith({
        code: "const retryMe = 1;",
        engine: "quickjs",
        language: "javascript",
        name: "",
      });

      vi.advanceTimersByTime(URL_PERSISTENCE_DEBOUNCE_MS);
      expect(urlPersistence.save).toHaveBeenCalledTimes(2);
      session.dispose();
    });

    it("clears URL when code is cleared to empty or whitespace after debounce", () => {
      vi.useFakeTimers();
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.setCode("   \n\t  ");

      expect(session.code()).toBe("   \n\t  ");
      expect(session.isShowingDefaultCode()).toBe(false);
      expect(urlPersistence.clear).not.toHaveBeenCalled();

      vi.advanceTimersByTime(URL_PERSISTENCE_DEBOUNCE_MS);
      expect(urlPersistence.clear).toHaveBeenCalledTimes(1);
    });

    it("arms pristine flag and clears URL when setCode is called with source default", () => {
      vi.useFakeTimers();
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.setCode("print('hello')", { source: "default" });

      expect(session.isShowingDefaultCode()).toBe(true);
      vi.advanceTimersByTime(URL_PERSISTENCE_DEBOUNCE_MS);
      expect(urlPersistence.clear).toHaveBeenCalledTimes(1);
    });

    it("cancels pending debounced URL persistence on reset, loadFile, setProjectName, selectEngine, and dispose", () => {
      vi.useFakeTimers();
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.setCode("stale edit 1");
      session.reset();
      vi.advanceTimersByTime(URL_PERSISTENCE_DEBOUNCE_MS);
      expect(urlPersistence.save).not.toHaveBeenCalled();
      expect(urlPersistence.clear).toHaveBeenCalledTimes(1);

      vi.mocked(urlPersistence.save).mockClear();
      session.setCode("stale edit 2");
      session.loadFile({
        content: "print('file')",
        engineId: "micropython",
        language: "python",
        name: "script.py",
      });
      vi.advanceTimersByTime(URL_PERSISTENCE_DEBOUNCE_MS);
      expect(urlPersistence.save).toHaveBeenCalledTimes(1);
      expect(urlPersistence.save).toHaveBeenLastCalledWith({
        code: "print('file')",
        engine: "micropython",
        language: "python",
        name: "script",
      });

      vi.mocked(urlPersistence.save).mockClear();
      session.setCode("renamed code");
      session.setProjectName("renamed");
      vi.advanceTimersByTime(URL_PERSISTENCE_DEBOUNCE_MS);
      expect(urlPersistence.save).toHaveBeenCalledTimes(1);
      expect(urlPersistence.save).toHaveBeenLastCalledWith({
        code: "renamed code",
        engine: "micropython",
        language: "python",
        name: "renamed",
      });

      vi.mocked(urlPersistence.save).mockClear();
      session.setCode("switched engine code");
      session.selectEngine("quickjs", "javascript");
      vi.advanceTimersByTime(URL_PERSISTENCE_DEBOUNCE_MS);
      expect(urlPersistence.save).toHaveBeenCalledTimes(1);
      expect(urlPersistence.save).toHaveBeenLastCalledWith({
        code: "switched engine code",
        engine: "quickjs",
        language: "javascript",
        name: "renamed",
      });

      vi.mocked(urlPersistence.save).mockClear();
      session.setCode("disposed edit");
      session.dispose();
      vi.advanceTimersByTime(URL_PERSISTENCE_DEBOUNCE_MS);
      expect(urlPersistence.save).not.toHaveBeenCalled();
    });
  });

  describe("cursor position", () => {
    it("updates cursor coordinates and selection metrics", () => {
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.setCursorPosition(10, 5, 12, 2);

      expect(session.cursorPosition()).toEqual({
        column: 5,
        line: 10,
        selectionLength: 12,
        selectionLines: 2,
      });
    });
  });

  describe("project name and shareability", () => {
    it("updates and sanitizes project name and updates displayName", () => {
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      // User adds code first
      session.setCode("console.log(1);");
      session.setProjectName("  awesome_demo  ");

      expect(session.projectName()).toBe("awesome_demo");
      expect(session.displayName()).toBe("awesome_demo");
      expect(urlPersistence.save).toHaveBeenCalledWith(
        expect.objectContaining({ name: "awesome_demo" })
      );

      session.setProjectName("   ");
      expect(session.projectName()).toBe("untitled_project");
      expect(session.displayName()).toBe("Untitled");
      expect(urlPersistence.save).toHaveBeenCalledWith(
        expect.objectContaining({ name: "" })
      );
    });

    it("updates shareable state", () => {
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.setShareableState(false);
      expect(session.isUrlShareable()).toBe(false);

      session.setShareableState(true);
      expect(session.isUrlShareable()).toBe(true);
    });
  });

  describe("engine selection and pristine buffer rule", () => {
    it("swaps code with new engine default snippet when buffer is pristine", () => {
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      expect(session.isShowingDefaultCode()).toBe(true);

      session.selectEngine("micropython", "python");

      expect(session.activeEngineId()).toBe("micropython");
      expect(session.activeLanguage()).toBe("python");
      expect(session.code()).toContain("MicroPython");
      expect(session.isShowingDefaultCode()).toBe(true);
      expect(urlPersistence.clear).toHaveBeenCalled();
    });

    it("preserves user-edited code when engine is swapped", () => {
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.setCode("const custom = true;");
      expect(session.isShowingDefaultCode()).toBe(false);

      session.selectEngine("micropython", "python");

      expect(session.activeEngineId()).toBe("micropython");
      expect(session.activeLanguage()).toBe("python");
      expect(session.code()).toBe("const custom = true;");
      expect(session.isShowingDefaultCode()).toBe(false);
      expect(urlPersistence.save).toHaveBeenCalledWith({
        code: "const custom = true;",
        engine: "micropython",
        language: "python",
        name: "",
      });
    });

    it("serializes multi-language engines with correct engine and language", () => {
      const mockRegistry: EngineRegistry = {
        ...engineRegistry,
        getDefinition: (id: string) => {
          if (id === "polyglot") {
            return {
              defaultInitParams: { timeout: 30_000 },
              fileExtensions: [".js", ".ts"],
              id: "polyglot",
              label: "Polyglot Engine",
              loadFactory: vi.fn(),
              paramDescriptors: [],
              supportedLanguages: ["javascript", "typescript"],
            };
          }
          return engineRegistry.getDefinition(id);
        },
      };

      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry: mockRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.setCode("let x = 1;");
      session.selectEngine("polyglot", "typescript");

      expect(urlPersistence.save).toHaveBeenCalledWith({
        code: "let x = 1;",
        engine: "polyglot",
        language: "typescript",
        name: "",
      });
    });
  });

  describe("reset", () => {
    it("clears URL, restores default code, resets cursor, name, and trust", () => {
      const urlPersistence = createMockUrlPersistence({
        code: "custom code",
        engine: "quickjs",
        language: "javascript",
        name: "my_project",
      });
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.setCursorPosition(5, 10, 4, 1);
      expect(session.isTrustRequired()).toBe(true);

      session.reset();

      expect(urlPersistence.clear).toHaveBeenCalled();
      expect(session.projectName()).toBe("untitled_project");
      expect(session.displayName()).toBe("Untitled");
      expect(session.cursorPosition()).toEqual({
        column: 1,
        line: 1,
        selectionLength: 0,
        selectionLines: 0,
      });
      expect(session.isTrustRequired()).toBe(false);
      expect(session.isShowingDefaultCode()).toBe(true);
      expect(session.code()).toContain("Welcome to Glyphide");
    });
  });

  describe("loadFile", () => {
    it("loads file content, strips extension for project name, switches engine, and arms trust gate", () => {
      const urlPersistence = createMockUrlPersistence(null);
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      session.loadFile({
        content: "print('imported from file')",
        engineId: "micropython",
        language: "python",
        name: "algorithm.py",
      });

      expect(session.code()).toBe("print('imported from file')");
      expect(session.projectName()).toBe("algorithm");
      expect(session.displayName()).toBe("algorithm");
      expect(session.activeEngineId()).toBe("micropython");
      expect(session.activeLanguage()).toBe("python");
      expect(session.isShowingDefaultCode()).toBe(false);
      expect(session.isTrustRequired()).toBe(true);

      expect(urlPersistence.save).toHaveBeenCalledWith({
        code: "print('imported from file')",
        engine: "micropython",
        language: "python",
        name: "algorithm",
      });
    });
  });

  describe("trust management", () => {
    it("grants trust and re-arms trust gate when requested", () => {
      const urlPersistence = createMockUrlPersistence({
        code: "alert('hi')",
        engine: "quickjs",
        language: "javascript",
        name: "",
      });
      const session = createWorkspaceSession({
        engineRegistry,
        isDefaultCodeEnabled,
        urlPersistence,
      });

      expect(session.isTrustRequired()).toBe(true);

      session.grantTrust();
      expect(session.isTrustRequired()).toBe(false);

      session.markTrustRequired();
      expect(session.isTrustRequired()).toBe(true);
    });
  });
});
