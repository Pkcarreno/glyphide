import type { EngineCapabilities } from "@glyphide/rpc-protocol/types";

/** Default maximum concurrent active timers (`setTimeout`/`setInterval`). @public */
export const DEFAULT_MAX_TIMERS = 1024;

/** Minimum allowed value for `maxTimers`. @public */
export const MIN_MAX_TIMERS = 1;

/** Maximum allowed value for `maxTimers`. @public */
export const MAX_MAX_TIMERS = 10_000;

/** Default maximum response body size in bytes for `fetch`. @public */
export const DEFAULT_MAX_FETCH_RESPONSE_BYTES = 4 * 1024 * 1024;

/** Minimum allowed value for `maxFetchResponseBytes`. @public */
export const MIN_MAX_FETCH_RESPONSE_BYTES = 1024;

/** Maximum allowed value for `maxFetchResponseBytes`. @public */
export const MAX_MAX_FETCH_RESPONSE_BYTES = 64 * 1024 * 1024;

export interface QuickJSEngineConfig {
  /**
   * Constructor-only override that permits loopback and private network targets.
   * Never read from `ENGINE.INIT` RPC parameters. Defaults to `false`.
   */
  allowPrivateNetwork?: boolean;
  /** Maximum response body size in bytes for `fetch`. Defaults to 4 MB. */
  maxFetchResponseBytes?: number;
  /** Maximum byte budget for retained console output. Defaults to 64 MB. */
  maxOutputMemory?: number;
  /** Maximum concurrent active timers (`setTimeout`/`setInterval`). Defaults to 1024. */
  maxTimers?: number;
  /** Maximum memory allowed for the QuickJS runtime in bytes. */
  memoryLimit?: number;
  /** Maximum execution time allowed for the QuickJS runtime in milliseconds. */
  timeout?: number;
}

/** AST token representing a single JS value serialized for transport. */
export type ConsoleToken =
  | { type: "string"; value: string }
  | { type: "number"; value: number | "NaN" | "Infinity" | "-Infinity" }
  | { type: "bigint"; value: string }
  | { type: "boolean"; value: boolean }
  | { type: "null" }
  | { type: "undefined" }
  | { type: "function"; name: string; source?: string }
  | { type: "symbol"; description: string }
  | { type: "circular" }
  | { type: "date"; value: string }
  | { type: "regexp"; source: string; flags: string }
  | { type: "map"; entries: [ConsoleToken, ConsoleToken][]; size: number }
  | { type: "set"; elements: ConsoleToken[]; size: number }
  | { type: "error"; name: string; message: string; stack?: string }
  | { type: "promise" }
  | { type: "array"; elements: ConsoleToken[]; length: number }
  | { type: "object"; properties: Record<string, ConsoleToken> };

/** Discriminated output payload for QuickJS engine. */
export type QuickJSOutputPayload =
  | {
      data: ConsoleToken[];
      type:
        | "error"
        | "info"
        | "log"
        | "warn"
        | "debug"
        | "table"
        | "group"
        | "groupCollapsed"
        | "groupEnd"
        | "timeLog"
        | "timeEnd"
        | "count"
        | "assert"
        | "trace";
    }
  | { data: string; type: "system" };

export const defaultCapabilities = {
  id: "quickjs",
  isInterruptible: true,
  isStateful: true,
  outputTypes: [
    "log",
    "warn",
    "error",
    "info",
    "debug",
    "table",
    "group",
    "groupCollapsed",
    "groupEnd",
    "timeLog",
    "timeEnd",
    "count",
    "assert",
    "trace",
  ] as const,
  supportedLanguages: ["javascript"] as const,
} satisfies EngineCapabilities;
