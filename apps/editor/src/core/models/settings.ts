import type { Accessor } from "solid-js";
import { createMemo, createSignal, createStore, untrack } from "solid-js";
import type { PersistencePort } from "../ports/persistence.ts";

const SETTINGS_STORAGE_KEY = "settings";
const DARK_COLOR_SCHEME_QUERY = "(prefers-color-scheme: dark)";
const EXPONENT_SEPARATOR_REGEX = /[eE]/u;

/**
 * Supported theme preferences.
 *
 * @public
 */
export const THEME_PREFERENCES = ["light", "dark", "system"] as const;

/**
 * Supported theme preferences.
 *
 * @public
 */
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

const VALID_THEME_PREFERENCES: ReadonlySet<string> = new Set(THEME_PREFERENCES);

/**
 * Numeric range and step constraints for a numeric Editor Setting.
 *
 * @public
 */
export interface NumericSettingConstraint {
  readonly max: number;
  readonly min: number;
  readonly step: number;
}

/**
 * Shape of all persisted editor settings.
 * Treated as an immutable snapshot per reactive update cycle.
 */
export interface EditorSettings {
  autoRunDelay: number;
  bufferFontSize: number;
  bufferLineHeight: number;
  isAutoRunEnabled: boolean;
  isClearOnRunEnabled: boolean;
  isDefaultCodeEnabled: boolean;
  isWordWrapEnabled: boolean;
  theme: ThemePreference;
  uiFontSize: number;
}

/**
 * Keys of `EditorSettings` whose values are numeric.
 *
 * @public
 */
export type NumericEditorSettingKey = {
  [K in keyof EditorSettings]: EditorSettings[K] extends number ? K : never;
}[keyof EditorSettings];

type BooleanEditorSettingKey = {
  [K in keyof EditorSettings]: EditorSettings[K] extends boolean ? K : never;
}[keyof EditorSettings];

/**
 * Single source of truth for bounds and step precision of numeric Editor Settings.
 *
 * @public
 */
export const NUMERIC_SETTING_CONSTRAINTS: Readonly<
  Record<NumericEditorSettingKey, NumericSettingConstraint>
> = {
  autoRunDelay: { max: 5000, min: 100, step: 50 },
  bufferFontSize: { max: 32, min: 8, step: 1 },
  bufferLineHeight: { max: 2.5, min: 1, step: 0.1 },
  uiFontSize: { max: 24, min: 10, step: 1 },
};

/** Safe defaults when no persisted settings exist. */
export const DEFAULT_SETTINGS: Readonly<EditorSettings> = {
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

/**
 * Pure model for global editor configuration.
 * Reads initial state from the persistence port and
 * writes back on every update. Views pull from this reactively.
 */
export interface SettingsModel {
  /** Unregisters system theme listeners on disposal. */
  dispose: () => void;
  /** Returns true when a setting differs from its default value. It reads reactively. */
  isModified: <K extends keyof EditorSettings>(key: K) => boolean;
  /** Resets a specific setting to its default value. */
  resetSetting: <K extends keyof EditorSettings>(key: K) => void;
  /** Effective color theme after resolving the "system" preference. */
  resolvedTheme: Accessor<"light" | "dark">;
  /** Reactive store — read any property reactively. */
  settings: EditorSettings;
  /** Applies a partial patch and persists the result. */
  updateSettings: (patch: Partial<EditorSettings>) => void;
}

/** Creates a `SettingsModel` backed by the given persistence port. */
export function createSettingsModel(
  persistence: PersistencePort
): SettingsModel {
  const initial = loadSettings(persistence);
  const [settings, setSettings] = createStore<EditorSettings>(initial);

  const mediaQuery =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(DARK_COLOR_SCHEME_QUERY)
      : null;

  const [isSystemDark, setIsSystemDark] = createSignal(
    mediaQuery?.matches ?? false
  );

  function handleMediaChange(event: MediaQueryListEvent): void {
    setIsSystemDark(event.matches);
  }

  if (mediaQuery && typeof mediaQuery.addEventListener === "function") {
    mediaQuery.addEventListener("change", handleMediaChange);
  }

  const resolvedTheme = createMemo<"light" | "dark">(() => {
    if (settings.theme === "dark" || settings.theme === "light") {
      return settings.theme;
    }
    return isSystemDark() ? "dark" : "light";
  });

  function updateSettings(patch: Partial<EditorSettings>): void {
    const current = untrack(() => ({ ...settings }));
    const sanitized = sanitizeSettings({ ...current, ...patch });
    setSettings((draft) => {
      Object.assign(draft, sanitized);
    });
    persistSettings(persistence, sanitized);
  }

  function isModified<K extends keyof EditorSettings>(key: K): boolean {
    return settings[key] !== DEFAULT_SETTINGS[key];
  }

  function resetSetting<K extends keyof EditorSettings>(key: K): void {
    updateSettings({ [key]: DEFAULT_SETTINGS[key] } as Partial<EditorSettings>);
  }

  function dispose(): void {
    if (mediaQuery && typeof mediaQuery.removeEventListener === "function") {
      mediaQuery.removeEventListener("change", handleMediaChange);
    }
  }

  return {
    dispose,
    isModified,
    resetSetting,
    resolvedTheme,
    settings,
    updateSettings,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && VALID_THEME_PREFERENCES.has(value);
}

function getOwnProperty(source: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(source, key) ? source[key] : undefined;
}

function getStepDecimalPlaces(step: number): number {
  if (!Number.isFinite(step) || step <= 0) {
    return 0;
  }
  const [coefficient, exponentPart] = step
    .toString()
    .split(EXPONENT_SEPARATOR_REGEX);
  const fractionalLength = coefficient.split(".")[1]?.length ?? 0;
  const exponent = exponentPart ? Number.parseInt(exponentPart, 10) : 0;
  return Math.max(0, fractionalLength - exponent);
}

function normalizeNumericValue(
  value: number,
  constraint: NumericSettingConstraint
): number {
  // Clamp before toFixed so extreme magnitudes never format into scientific notation.
  const bounded = Math.min(Math.max(value, constraint.min), constraint.max);
  const decimals = Math.min(getStepDecimalPlaces(constraint.step), 100);
  const rounded = Number(bounded.toFixed(decimals));
  const clamped = Math.min(Math.max(rounded, constraint.min), constraint.max);
  return Object.is(clamped, -0) ? 0 : clamped;
}

function sanitizeNumericSetting(
  source: Record<string, unknown>,
  key: NumericEditorSettingKey
): number {
  const value = getOwnProperty(source, key);
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_SETTINGS[key];
  }
  return normalizeNumericValue(value, NUMERIC_SETTING_CONSTRAINTS[key]);
}

function sanitizeBooleanSetting(
  source: Record<string, unknown>,
  key: BooleanEditorSettingKey
): boolean {
  const value = getOwnProperty(source, key);
  return typeof value === "boolean" ? value : DEFAULT_SETTINGS[key];
}

function sanitizeSettings(source: Record<string, unknown>): EditorSettings {
  const theme = getOwnProperty(source, "theme");
  return {
    autoRunDelay: sanitizeNumericSetting(source, "autoRunDelay"),
    bufferFontSize: sanitizeNumericSetting(source, "bufferFontSize"),
    bufferLineHeight: sanitizeNumericSetting(source, "bufferLineHeight"),
    isAutoRunEnabled: sanitizeBooleanSetting(source, "isAutoRunEnabled"),
    isClearOnRunEnabled: sanitizeBooleanSetting(source, "isClearOnRunEnabled"),
    isDefaultCodeEnabled: sanitizeBooleanSetting(
      source,
      "isDefaultCodeEnabled"
    ),
    isWordWrapEnabled: sanitizeBooleanSetting(source, "isWordWrapEnabled"),
    theme: isThemePreference(theme) ? theme : DEFAULT_SETTINGS.theme,
    uiFontSize: sanitizeNumericSetting(source, "uiFontSize"),
  };
}

function loadSettings(persistence: PersistencePort): EditorSettings {
  const raw = persistence.get(SETTINGS_STORAGE_KEY);
  if (!raw) {
    return { ...DEFAULT_SETTINGS };
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return { ...DEFAULT_SETTINGS };
    }
    return sanitizeSettings(parsed);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function persistSettings(
  persistence: PersistencePort,
  settings: EditorSettings
): void {
  persistence.set(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
}
