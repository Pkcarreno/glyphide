import { defaultFormat } from "../output-formatter.ts";
import { parsePositiveFiniteNumber } from "../param-descriptors.ts";
import type {
  EngineDefaultInitParams,
  TypedEngineDefinition,
} from "../types.ts";

type MockInitParams = Pick<EngineDefaultInitParams, "timeout">;

/** Static definition for the dev-only Mock execution engine. */
export const mockEngineDefinition: TypedEngineDefinition<MockInitParams> = {
  defaultInitParams: { timeout: 30_000 },
  fileExtensions: [],
  id: "mock",
  label: "Mock Test Engine",
  loadFactory: async () => {
    const { createMockWorker } = await import("@glyphide/mock-engine/adapter");
    return createMockWorker;
  },
  outputFormatter: {
    format(entry) {
      const text = String(entry.data ?? "");
      switch (entry.type as string) {
        case "log":
        case "print":
          return { text, variant: "log" };
        case "warn":
          return { text, variant: "warn" };
        case "system":
          return { text, variant: "system" };
        default:
          return defaultFormat(entry);
      }
    },
  },
  paramDescriptors: [
    {
      isEditable: true,
      key: "timeout",
      label: "Execution Timeout (ms)",
      parseConfirmed: parsePositiveFiniteNumber,
    },
  ],
  supportedLanguages: ["plaintext"],
};
