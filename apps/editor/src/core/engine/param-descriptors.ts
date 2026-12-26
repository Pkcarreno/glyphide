import type { EngineParamDescriptor } from "./types.ts";

const BYTES_PER_MEGABYTE = 1024 * 1024;
const MILLISECONDS_PER_SECOND = 1000;

/** Accepts positive finite numbers and rejects all other values. */
export function parsePositiveFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value;
  }
  return undefined;
}

/** Accepts positive integers and rejects floats and all other values. */
export function parsePositiveInteger(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return value;
  }
  return undefined;
}

export function megabytesToBytes(value: unknown): number {
  return Number(value) * BYTES_PER_MEGABYTE;
}

export function bytesToMegabytes(value: unknown): number {
  return Number(value) / BYTES_PER_MEGABYTE;
}

function secondsToMilliseconds(value: unknown): number {
  return Number(value) * MILLISECONDS_PER_SECOND;
}

function millisecondsToSeconds(value: unknown): number {
  return Number(value) / MILLISECONDS_PER_SECOND;
}

/** Shared descriptor for execution timeout edited in seconds and stored in milliseconds. */
export const TIMEOUT_SECONDS_PARAM_DESCRIPTOR: EngineParamDescriptor<
  "timeout",
  number
> = {
  inputProps: { max: 120, min: 1, step: 1 },
  inputType: "compact-number",
  isEditable: true,
  key: "timeout",
  label: "Execution Timeout (s)",
  parseConfirmed: parsePositiveFiniteNumber,
  toModel: secondsToMilliseconds,
  toView: millisecondsToSeconds,
};

/** Shared descriptor for console output memory budget edited in MB and stored in bytes. */
export const MAX_OUTPUT_MEMORY_PARAM_DESCRIPTOR: EngineParamDescriptor<
  "maxOutputMemory",
  number
> = {
  inputProps: { max: 512, min: 16, step: 16 },
  inputType: "compact-number",
  isEditable: true,
  key: "maxOutputMemory",
  label: "Max Output Memory (MB)",
  parseConfirmed: parsePositiveFiniteNumber,
  toModel: megabytesToBytes,
  toView: bytesToMegabytes,
};
