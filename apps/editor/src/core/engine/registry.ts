import type { EngineWorkerFactory } from "@glyphide/orchestrator";
import { micropythonEngineDefinition } from "./definitions/micropython.ts";
import { mockEngineDefinition } from "./definitions/mock.ts";
import { quickjsEngineDefinition } from "./definitions/quickjs.ts";
import type {
  EngineDefinition,
  EngineEntry,
  EngineId,
  EngineRegistry,
  ResolvedEngine,
} from "./types.ts";

/** Creates the default `EngineRegistry` with QuickJS, MicroPython, and Mock engines. */
export function createEngineRegistry(): EngineRegistry {
  // Mock engine is dev/test only — Vite statically replaces `import.meta.env.DEV`
  // to `false` in production so Rollup tree-shakes `@glyphide/mock-engine`.
  const definitions: EngineDefinition[] = [
    micropythonEngineDefinition,
    quickjsEngineDefinition,
    ...(import.meta.env.DEV ? [mockEngineDefinition] : []),
  ];

  const definitionMap = new Map(definitions.map((d) => [d.id, d]));

  function getDefinition(id: EngineId): EngineDefinition {
    const definition = definitionMap.get(id);
    if (!definition) {
      throw new Error(`Unknown engine: "${id}"`);
    }
    return definition;
  }

  function loadFactory(id: EngineId): Promise<EngineWorkerFactory> {
    const definition = getDefinition(id);
    return definition.loadFactory();
  }

  function resolveByExtension(extension: string): ResolvedEngine | null {
    if (!extension) {
      return null;
    }
    const normalized = extension.startsWith(".")
      ? extension.toLowerCase()
      : `.${extension.toLowerCase()}`;

    for (const def of definitions) {
      if (def.fileExtensions.some((ext) => ext.toLowerCase() === normalized)) {
        return {
          engineId: def.id,
          language: def.supportedLanguages[0] ?? "",
        };
      }
    }
    return null;
  }

  const supportedExtensions: readonly string[] = Array.from(
    new Set(definitions.flatMap((d) => d.fileExtensions))
  );

  return {
    engines: definitions,
    getDefinition,
    loadFactory,
    resolveByExtension,
    supportedExtensions,
  };
}

/**
 * Expands all engine definitions into selectable entries,
 * one per supported language.
 */
export function getEngineEntries(registry: EngineRegistry): EngineEntry[] {
  return registry.engines.flatMap((def) =>
    def.supportedLanguages.map((language) => {
      const langLabel = language.charAt(0).toUpperCase() + language.slice(1);
      return {
        engineId: def.id,
        label: `${def.label} - ${langLabel}`,
        language,
      };
    })
  );
}
