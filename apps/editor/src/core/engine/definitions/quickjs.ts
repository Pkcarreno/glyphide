import type {
  ConsoleToken,
  QuickJSEngineConfig,
} from "@glyphide/quickjs-engine/types";
import {
  DEFAULT_MAX_FETCH_RESPONSE_BYTES,
  DEFAULT_MAX_TIMERS,
} from "@glyphide/quickjs-engine/types";
import { createQuickJSWorker } from "@glyphide/quickjs-engine/worker-factory";
import { DEFAULT_MAX_OUTPUT_MEMORY_BYTES } from "@glyphide/rpc-protocol/constants";
import { QUICKJS_DEFAULT_BUFFER_CODE } from "../../data/quickjs-default-buffer-code.ts";
import type { ConsoleVariant } from "../output-formatter.ts";
import {
  defaultFormat,
  isConsoleTokenArray,
  typeToVariant,
} from "../output-formatter.ts";
import {
  bytesToMegabytes,
  MAX_OUTPUT_MEMORY_PARAM_DESCRIPTOR,
  megabytesToBytes,
  parsePositiveInteger,
  TIMEOUT_SECONDS_PARAM_DESCRIPTOR,
} from "../param-descriptors.ts";
import type { TypedEngineDefinition } from "../types.ts";

type QuickJSInitParams = Omit<QuickJSEngineConfig, "allowPrivateNetwork">;

/** Static definition for the QuickJS execution engine. */
export const quickjsEngineDefinition: TypedEngineDefinition<QuickJSInitParams> =
  {
    defaultBufferCode: QUICKJS_DEFAULT_BUFFER_CODE,
    defaultInitParams: {
      maxFetchResponseBytes: DEFAULT_MAX_FETCH_RESPONSE_BYTES,
      maxOutputMemory: DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
      maxTimers: DEFAULT_MAX_TIMERS,
      timeout: 30_000,
    },
    fileExtensions: [".js"],
    id: "quickjs",
    label: "QuickJS Engine",
    loadFactory: () => Promise.resolve(createQuickJSWorker),
    outputFormatter: {
      format(entry) {
        if (entry.type === "system") {
          return { text: String(entry.data ?? ""), variant: "system" };
        }
        // Guard: data must be ConsoleToken[] — falls back to string on mismatch
        if (isConsoleTokenArray(entry.data)) {
          const tokens = entry.data as ConsoleToken[];
          const variant: ConsoleVariant = typeToVariant(entry.type);
          return { tokens, variant };
        }
        return defaultFormat(entry);
      },
    },
    paramDescriptors: [
      TIMEOUT_SECONDS_PARAM_DESCRIPTOR,
      MAX_OUTPUT_MEMORY_PARAM_DESCRIPTOR,
      {
        inputProps: { max: 4096, min: 16, step: 64 },
        inputType: "compact-number",
        isEditable: true,
        key: "maxTimers",
        label: "Max Active Timers",
        parseConfirmed: parsePositiveInteger,
      },
      {
        inputProps: { max: 64, min: 1, step: 1 },
        inputType: "compact-number",
        isEditable: true,
        key: "maxFetchResponseBytes",
        label: "Max Fetch Response (MB)",
        parseConfirmed: parsePositiveInteger,
        toModel: megabytesToBytes,
        toView: bytesToMegabytes,
      },
    ],
    supportedLanguages: ["javascript"],
  };
