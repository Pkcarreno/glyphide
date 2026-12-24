import { createEffect, createRoot, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PersistencePort } from "../ports/persistence.ts";
import {
  createSettingsModel,
  DEFAULT_SETTINGS,
  NUMERIC_SETTING_CONSTRAINTS,
  THEME_PREFERENCES,
} from "./settings.ts";

function createMockPersistence(
  initialData: Record<string, string> = {}
): PersistencePort {
  const data = new Map(Object.entries(initialData));
  return {
    get: (key) => data.get(key) ?? null,
    remove: (key) => data.delete(key),
    set: (key, val) => data.set(key, val),
  };
}

function createMockMatchMedia(initialMatches: boolean) {
  let matches = initialMatches;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();

  const addEventListener = vi.fn(
    (type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === "change" && typeof listener === "function") {
        listeners.add(listener as (event: MediaQueryListEvent) => void);
      }
    }
  );

  const removeEventListener = vi.fn(
    (type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === "change" && typeof listener === "function") {
        listeners.delete(listener as (event: MediaQueryListEvent) => void);
      }
    }
  );

  const mediaQueryList = {
    addEventListener,
    get matches() {
      return matches;
    },
    media: "(prefers-color-scheme: dark)",
    removeEventListener,
  } as unknown as MediaQueryList;

  return {
    addEventListener,
    dispatchChange(nextMatches: boolean) {
      matches = nextMatches;
      const event = { matches: nextMatches } as MediaQueryListEvent;
      for (const listener of listeners) {
        listener(event);
      }
    },
    listenerCount: () => listeners.size,
    matchMedia: vi.fn(() => mediaQueryList),
    removeEventListener,
  };
}

const originalMatchMedia = window.matchMedia;

function setWindowMatchMedia(
  value: ((query: string) => MediaQueryList) | undefined
): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value,
    writable: true,
  });
}

const EXPECTED_DEFAULT_SETTINGS = {
  autoRunDelay: 750,
  bufferFontSize: 15,
  bufferLineHeight: 1.3,
  isAutoRunEnabled: true,
  isClearOnRunEnabled: true,
  isDefaultCodeEnabled: true,
  isWordWrapEnabled: false,
  theme: "system",
  uiFontSize: 16,
};

describe("SettingsModel", () => {
  afterEach(() => {
    setWindowMatchMedia(originalMatchMedia);
  });
  it("exports numeric setting constraints, theme preferences, and default uiFontSize 16", () => {
    expect(NUMERIC_SETTING_CONSTRAINTS).toEqual({
      autoRunDelay: { max: 5000, min: 100, step: 50 },
      bufferFontSize: { max: 32, min: 8, step: 1 },
      bufferLineHeight: { max: 2.5, min: 1, step: 0.1 },
      uiFontSize: { max: 24, min: 10, step: 1 },
    });
    expect(THEME_PREFERENCES).toEqual(["light", "dark", "system"]);
    expect(DEFAULT_SETTINGS.uiFontSize).toBe(16);
  });

  it("initializes with default settings if persistence is empty", () => {
    const persistence = createMockPersistence();
    const model = createSettingsModel(persistence);

    expect(model.settings.theme).toBe("system");
    expect(model.settings.isWordWrapEnabled).toBe(false);
    expect(model.settings.uiFontSize).toBe(16);
    expect(model.settings.bufferFontSize).toBe(15);
    expect(model.settings.bufferLineHeight).toBe(1.3);
    expect(model.settings.autoRunDelay).toBe(750);
  });

  it("defaults isDefaultCodeEnabled to true so new projects ship with starter code", () => {
    const persistence = createMockPersistence();
    const model = createSettingsModel(persistence);

    expect(model.settings.isDefaultCodeEnabled).toBe(true);
  });

  it("merges legacy localStorage settings by defaulting missing isDefaultCodeEnabled to true", () => {
    // Simulate a returning user whose persisted settings predate the field.
    const persistence = createMockPersistence({
      settings: JSON.stringify({ isWordWrapEnabled: true, theme: "dark" }),
    });
    const model = createSettingsModel(persistence);

    expect(model.settings.theme).toBe("dark");
    expect(model.settings.isWordWrapEnabled).toBe(true);
    // Missing key falls back to DEFAULT_SETTINGS
    expect(model.settings.isDefaultCodeEnabled).toBe(true);
  });

  it("loads settings from persistence port", () => {
    const persistence = createMockPersistence({
      settings: JSON.stringify({ isWordWrapEnabled: true, theme: "dark" }),
    });
    const model = createSettingsModel(persistence);

    expect(model.settings.theme).toBe("dark");
    expect(model.settings.isWordWrapEnabled).toBe(true);
    // Preserves defaults for missing keys
    expect(model.settings.isClearOnRunEnabled).toBe(true);
  });

  it("falls back to defaults for malformed and non-object persisted JSON", () => {
    const payloads = ["{invalid", "null", "[]", "42", '"dark"'];

    for (const payload of payloads) {
      const model = createSettingsModel(
        createMockPersistence({ settings: payload })
      );
      expect(model.settings).toEqual(EXPECTED_DEFAULT_SETTINGS);
      model.dispose();
    }
  });

  it("falls back per field for mistyped values and strips unknown keys on load", () => {
    const persistence = createMockPersistence({
      settings: JSON.stringify({
        autoRunDelay: "300",
        bufferFontSize: null,
        extraKey: "should-not-exist",
        isAutoRunEnabled: "true",
        isClearOnRunEnabled: 1,
        isDefaultCodeEnabled: null,
        isWordWrapEnabled: true,
        theme: "sepia",
        uiFontSize: "20",
      }),
    });
    const model = createSettingsModel(persistence);

    expect(model.settings).toEqual({
      ...EXPECTED_DEFAULT_SETTINGS,
      isWordWrapEnabled: true,
    });
    expect("extraKey" in model.settings).toBe(false);
    model.dispose();
  });

  it("clamps and rounds out-of-range numeric settings on load", () => {
    const lowModel = createSettingsModel(
      createMockPersistence({
        settings: JSON.stringify({
          autoRunDelay: 10,
          bufferFontSize: 2,
          bufferLineHeight: 0.2,
          uiFontSize: 4,
        }),
      })
    );
    expect(lowModel.settings.uiFontSize).toBe(10);
    expect(lowModel.settings.bufferFontSize).toBe(8);
    expect(lowModel.settings.bufferLineHeight).toBe(1);
    expect(lowModel.settings.autoRunDelay).toBe(100);
    lowModel.dispose();

    const highModel = createSettingsModel(
      createMockPersistence({
        settings: JSON.stringify({
          autoRunDelay: 9000,
          bufferFontSize: 64,
          bufferLineHeight: 4.8,
          uiFontSize: 99,
        }),
      })
    );
    expect(highModel.settings.uiFontSize).toBe(24);
    expect(highModel.settings.bufferFontSize).toBe(32);
    expect(highModel.settings.bufferLineHeight).toBe(2.5);
    expect(highModel.settings.autoRunDelay).toBe(5000);
    highModel.dispose();

    const precisionModel = createSettingsModel(
      createMockPersistence({
        settings: JSON.stringify({
          autoRunDelay: 275.4,
          bufferFontSize: 14.4,
          bufferLineHeight: 1.26,
          uiFontSize: 16.6,
        }),
      })
    );
    expect(precisionModel.settings.uiFontSize).toBe(17);
    expect(precisionModel.settings.bufferFontSize).toBe(14);
    expect(precisionModel.settings.bufferLineHeight).toBe(1.3);
    expect(precisionModel.settings.autoRunDelay).toBe(275);
    precisionModel.dispose();
  });

  it("updates settings and persists them", () => {
    const persistence = createMockPersistence();
    const model = createSettingsModel(persistence);

    model.updateSettings({ theme: "light" });
    flush();

    expect(model.settings.theme).toBe("light");
    const raw = persistence.get("settings");
    const saved = JSON.parse(raw ?? "{}");
    expect(saved.theme).toBe("light");
  });

  it("clamps and rounds numeric values on updateSettings in memory and persistence", () => {
    const persistence = createMockPersistence();
    const model = createSettingsModel(persistence);

    model.updateSettings({
      autoRunDelay: 275.6,
      bufferFontSize: -1e30,
      bufferLineHeight: 1.26,
      uiFontSize: 1e30,
    });
    flush();

    expect(model.settings.autoRunDelay).toBe(276);
    expect(model.settings.bufferFontSize).toBe(8);
    expect(model.settings.bufferLineHeight).toBe(1.3);
    expect(model.settings.uiFontSize).toBe(24);

    const saved = JSON.parse(persistence.get("settings") ?? "{}");
    expect(saved.autoRunDelay).toBe(276);
    expect(saved.bufferFontSize).toBe(8);
    expect(saved.bufferLineHeight).toBe(1.3);
    expect(saved.uiFontSize).toBe(24);

    model.updateSettings({
      autoRunDelay: 9999,
      bufferFontSize: 999,
      bufferLineHeight: -1,
      uiFontSize: 1,
    });
    flush();

    expect(model.settings.autoRunDelay).toBe(5000);
    expect(model.settings.bufferFontSize).toBe(32);
    expect(model.settings.bufferLineHeight).toBe(1);
    expect(model.settings.uiFontSize).toBe(10);

    const clampedSaved = JSON.parse(persistence.get("settings") ?? "{}");
    expect(clampedSaved.autoRunDelay).toBe(5000);
    expect(clampedSaved.bufferFontSize).toBe(32);
    expect(clampedSaved.bufferLineHeight).toBe(1);
    expect(clampedSaved.uiFontSize).toBe(10);

    model.dispose();
  });

  it("falls back per field on invalid updateSettings patches and strips unknown keys", () => {
    const persistence = createMockPersistence();
    const model = createSettingsModel(persistence);

    model.updateSettings({
      bufferFontSize: 20,
      isWordWrapEnabled: true,
      theme: "dark",
    });
    flush();

    model.updateSettings({
      autoRunDelay: Number.NaN,
      bufferLineHeight: Number.POSITIVE_INFINITY,
      extraUnknown: "ignored",
      isAutoRunEnabled: "yes",
      isClearOnRunEnabled: 0,
      theme: "invalid",
      uiFontSize: "18",
    } as unknown as Parameters<typeof model.updateSettings>[0]);
    flush();

    const expected = {
      ...EXPECTED_DEFAULT_SETTINGS,
      bufferFontSize: 20,
      isWordWrapEnabled: true,
    };
    expect(model.settings).toEqual(expected);
    expect("extraUnknown" in model.settings).toBe(false);

    const saved = JSON.parse(persistence.get("settings") ?? "{}");
    expect(saved).toEqual(expected);
    expect("extraUnknown" in saved).toBe(false);

    model.updateSettings({
      uiFontSize: Number.NEGATIVE_INFINITY,
    });
    flush();
    expect(model.settings.uiFontSize).toBe(16);

    model.dispose();
  });

  it("resets a specific setting to its default value", () => {
    const persistence = createMockPersistence();
    const model = createSettingsModel(persistence);

    model.updateSettings({ theme: "dark", uiFontSize: 20 });
    flush();
    expect(model.settings.theme).toBe("dark");
    expect(model.settings.uiFontSize).toBe(20);

    model.resetSetting("theme");
    flush();
    expect(model.settings.theme).toBe("system");
    expect(model.settings.uiFontSize).toBe(20);

    const raw = persistence.get("settings");
    const saved = JSON.parse(raw ?? "{}");
    expect(saved.theme).toBe("system");
  });

  it("reports isModified per field from defaults and persisted values without global reset", () => {
    const freshModel = createSettingsModel(createMockPersistence());
    const keys: (keyof typeof DEFAULT_SETTINGS)[] = [
      "autoRunDelay",
      "bufferFontSize",
      "bufferLineHeight",
      "isAutoRunEnabled",
      "isClearOnRunEnabled",
      "isDefaultCodeEnabled",
      "isWordWrapEnabled",
      "theme",
      "uiFontSize",
    ];
    for (const key of keys) {
      expect(freshModel.isModified(key)).toBe(false);
    }
    expect("resetAll" in freshModel).toBe(false);
    expect("resetSettings" in freshModel).toBe(false);
    freshModel.dispose();

    const loadedModel = createSettingsModel(
      createMockPersistence({
        settings: JSON.stringify({ theme: "dark" }),
      })
    );
    expect(loadedModel.isModified("theme")).toBe(true);
    expect(loadedModel.isModified("uiFontSize")).toBe(false);
    loadedModel.dispose();
  });

  it("tracks isModified reactively per key and resets to false after resetSetting or fallback", () => {
    const model = createSettingsModel(createMockPersistence());
    const observedTheme: boolean[] = [];

    const disposeRoot = createRoot((dispose) => {
      createEffect(
        () => model.isModified("theme"),
        (modified) => {
          observedTheme.push(modified);
        }
      );
      return dispose;
    });

    flush();
    expect(observedTheme).toEqual([false]);

    model.updateSettings({ theme: "dark" });
    flush();
    expect(observedTheme).toEqual([false, true]);

    // Updating an unrelated key must not re-fire the theme effect.
    model.updateSettings({ uiFontSize: 20 });
    flush();
    expect(observedTheme).toEqual([false, true]);
    expect(model.isModified("uiFontSize")).toBe(true);

    model.resetSetting("theme");
    flush();
    expect(observedTheme).toEqual([false, true, false]);

    model.updateSettings({ uiFontSize: 16.4 });
    flush();
    expect(model.isModified("uiFontSize")).toBe(false);

    model.updateSettings({ uiFontSize: 20 });
    flush();
    expect(model.isModified("uiFontSize")).toBe(true);

    model.updateSettings({ uiFontSize: Number.NaN });
    flush();
    expect(model.isModified("uiFontSize")).toBe(false);

    disposeRoot();
    model.dispose();
  });

  it("resolves explicit light and dark themes regardless of system preference", () => {
    const mockMedia = createMockMatchMedia(true);
    setWindowMatchMedia(mockMedia.matchMedia);

    const model = createSettingsModel(
      createMockPersistence({ settings: JSON.stringify({ theme: "light" }) })
    );
    expect(model.resolvedTheme()).toBe("light");

    model.updateSettings({ theme: "dark" });
    flush();
    expect(model.resolvedTheme()).toBe("dark");

    mockMedia.dispatchChange(false);
    flush();
    expect(model.resolvedTheme()).toBe("dark");

    model.dispose();
  });

  it("resolves system theme from matchMedia and updates on change events", () => {
    const mockMedia = createMockMatchMedia(false);
    setWindowMatchMedia(mockMedia.matchMedia);

    const model = createSettingsModel(createMockPersistence());
    expect(model.resolvedTheme()).toBe("light");

    mockMedia.dispatchChange(true);
    flush();
    expect(model.resolvedTheme()).toBe("dark");

    mockMedia.dispatchChange(false);
    flush();
    expect(model.resolvedTheme()).toBe("light");

    model.dispose();
  });

  it("updates resolvedTheme when switching between explicit and system themes", () => {
    const mockMedia = createMockMatchMedia(true);
    setWindowMatchMedia(mockMedia.matchMedia);

    const model = createSettingsModel(
      createMockPersistence({ settings: JSON.stringify({ theme: "light" }) })
    );
    expect(model.resolvedTheme()).toBe("light");

    model.updateSettings({ theme: "system" });
    flush();
    expect(model.resolvedTheme()).toBe("dark");

    mockMedia.dispatchChange(false);
    flush();
    expect(model.resolvedTheme()).toBe("light");

    model.dispose();
  });

  it("defaults resolvedTheme to light when window.matchMedia is unavailable", () => {
    setWindowMatchMedia(undefined);

    const model = createSettingsModel(createMockPersistence());
    expect(model.resolvedTheme()).toBe("light");

    model.updateSettings({ theme: "dark" });
    flush();
    expect(model.resolvedTheme()).toBe("dark");

    model.resetSetting("theme");
    flush();
    expect(model.resolvedTheme()).toBe("light");

    expect(() => model.dispose()).not.toThrow();
  });

  it("removes the matchMedia change listener on dispose", () => {
    const mockMedia = createMockMatchMedia(false);
    setWindowMatchMedia(mockMedia.matchMedia);

    const model = createSettingsModel(createMockPersistence());
    expect(mockMedia.listenerCount()).toBe(1);
    expect(mockMedia.addEventListener).toHaveBeenCalledWith(
      "change",
      expect.any(Function)
    );

    model.dispose();
    expect(mockMedia.listenerCount()).toBe(0);
    expect(mockMedia.removeEventListener).toHaveBeenCalledWith(
      "change",
      expect.any(Function)
    );

    mockMedia.dispatchChange(true);
    flush();
    expect(model.resolvedTheme()).toBe("light");
  });
});
