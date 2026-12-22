import type { EngineCapabilities } from "@glyphide/rpc-protocol/types";

export interface MicropythonEngineConfig {
  /** Maximum byte budget for retained console output. Defaults to 64 MB. */
  maxOutputMemory?: number;
  /**
   * The maximum amount of memory the engine can use.
   */
  memoryLimit?: number;
  /** Maximum execution time allowed for the Micropython runtime in milliseconds */
  timeout?: number;
}

/** Discriminated output payload for Micropython engine. */
export type MicropythonOutputPayload =
  | { data: string; type: "stderr" | "stdout" }
  | { data: string; type: "system" };

export const defaultCapabilities = {
  id: "micropython",
  isInterruptible: false,
  isStateful: true,
  outputTypes: ["stderr", "stdout", "system"] as const,
  supportedLanguages: ["python"] as const,
} satisfies EngineCapabilities;
