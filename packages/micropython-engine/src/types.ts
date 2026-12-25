import type { EngineCapabilities } from "@glyphide/rpc-protocol/types";

/** @public */
export {
  DEFAULT_MAX_FETCH_RESPONSE_BYTES,
  MAX_MAX_FETCH_RESPONSE_BYTES,
  MIN_MAX_FETCH_RESPONSE_BYTES,
} from "@glyphide/network-policy/constants";

export interface MicropythonEngineConfig {
  /**
   * Constructor-only override that permits loopback and private network targets.
   * Never read from `ENGINE.INIT` RPC parameters. Defaults to `false`.
   */
  allowPrivateNetwork?: boolean;
  /** Maximum size, in bytes, for an outbound HTTP response body. Defaults to 4 MB. */
  maxFetchResponseBytes?: number;
  /** Maximum byte budget for retained console output. Defaults to 64 MB. */
  maxOutputMemory?: number;
  /** Maximum memory allowed for the MicroPython runtime in bytes. */
  memoryLimit?: number;
  /** Maximum execution time allowed for the MicroPython runtime in milliseconds. */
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
