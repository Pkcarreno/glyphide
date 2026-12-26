import type { EngineWorkerFactory } from "@glyphide/orchestrator";
import type { EngineInitParams } from "@glyphide/rpc-protocol/types";
import type { OutputFormatter } from "./output-formatter.ts";

/** Engine identifiers are strings validated at runtime. */
export type EngineId = string;

/** Selectable combination of an engine and a specific language. */
export interface EngineEntry {
  engineId: EngineId;
  /** Human-readable label shown in the selector (e.g., "QuickJS - JavaScript"). */
  label: string;
  language: string;
}

/** Base default `ENGINE.INIT` parameters shared across engines, excluding `language`. */
export type EngineDefaultInitParams = Omit<EngineInitParams, "language">;

/** Runtime `ENGINE.INIT` parameter map carrying protocol fields and engine-specific keys. */
export type EngineInitParamsRecord = EngineInitParams & Record<string, unknown>;

/**
 * Descriptor for an engine-specific configuration parameter.
 *
 * @public
 */
export interface EngineParamDescriptor<
  TKey extends string = string,
  TValue = unknown,
> {
  /** Props passed to the UI input component. */
  inputProps?: Record<string, unknown>;
  /** UI presentation type for the parameter. */
  inputType?: "compact-number" | "text";
  /** Indicates whether the parameter can be edited by the user in the UI. */
  isEditable: boolean;
  /** Unique key identifying the parameter in the engine initialization payload. */
  key: TKey;
  /** Human-readable label for the parameter shown in the UI. */
  label: string;
  /** Validates and normalizes a confirmed `ENGINE.INIT` value; returns `undefined` when invalid. */
  parseConfirmed?: (value: unknown) => TValue | undefined;
  /** Transforms the value from the UI (view) back to the internal model (params). */
  toModel?: (viewValue: unknown) => TValue;
  /** Transforms the value from the internal model (params) to the UI (view). */
  toView?: (modelValue: unknown) => unknown;
}

type EngineParamDescriptorFor<TInitParams extends EngineDefaultInitParams> = {
  [TKey in Extract<keyof TInitParams, string>]: EngineParamDescriptor<
    TKey,
    Exclude<TInitParams[TKey], undefined>
  >;
}[Extract<keyof TInitParams, string>];

/**
 * Static definition of a lazily-loadable execution engine.
 *
 * @public
 */
export interface EngineDefinition<
  TInitParams extends EngineDefaultInitParams = EngineDefaultInitParams,
  TParamDescriptor extends EngineParamDescriptor = EngineParamDescriptor,
> {
  /**
   * Curated default snippet for new projects using this engine.
   * Optional: engines without it (e.g., dev-only mock) fall back to `""`.
   * Consumed by the editor core to seed the buffer at startup, on engine
   * switch over a pristine buffer, and on `RESET_PROJECT_STATE`.
   */
  defaultBufferCode?: string;
  /** Default INIT params sent to this engine (language is overridden per entry). */
  defaultInitParams: Readonly<TInitParams>;
  /** File extensions associated with this engine (e.g. `[".js"]`, `[".py"]`). */
  fileExtensions: readonly string[];
  id: EngineId;
  /** Human-readable engine name. */
  label: string;
  loadFactory: () => Promise<EngineWorkerFactory>;
  /**
   * Optional engine-specific output formatter.
   * When absent, the ConsolePane falls back to `defaultFormat`.
   * Formatters receive `OutputEntry` with `data: unknown` and MUST
   * assert the concrete payload type internally with a runtime guard.
   */
  outputFormatter?: OutputFormatter;
  /** Metadata describing each configurable parameter. */
  paramDescriptors: readonly TParamDescriptor[];
  /** Languages this engine can execute. Declared statically. */
  supportedLanguages: readonly string[];
}

/**
 * Strongly typed engine definition whose defaults and parameter descriptors
 * are restricted to the keys and value types of `TInitParams`.
 */
export type TypedEngineDefinition<TInitParams extends EngineDefaultInitParams> =
  EngineDefinition<TInitParams, EngineParamDescriptorFor<TInitParams>>;

/**
 * Resolved engine entry for a file extension.
 *
 * @public
 */
export interface ResolvedEngine {
  engineId: EngineId;
  language: string;
}

/**
 * Immutable catalog of available execution engines.
 * Provides lookup by `EngineId` and lazy-loading of worker factories.
 */
export interface EngineRegistry {
  /** All registered engine definitions. */
  engines: readonly EngineDefinition[];
  /** Retrieves a definition by ID. Throws if not found. */
  getDefinition: (id: EngineId) => EngineDefinition;
  /** Dynamically loads and returns the worker factory for an engine. */
  loadFactory: (id: EngineId) => Promise<EngineWorkerFactory>;
  /** Resolves a file extension to its matching engine and primary language. */
  resolveByExtension: (extension: string) => ResolvedEngine | null;
  /** All unique file extensions supported across registered engines. */
  supportedExtensions: readonly string[];
}
