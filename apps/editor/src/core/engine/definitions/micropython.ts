import type { MicropythonEngineConfig } from "@glyphide/micropython-engine/types";
import { DEFAULT_MAX_OUTPUT_MEMORY_BYTES } from "@glyphide/rpc-protocol/constants";
import { PYTHON_DEFAULT_BUFFER_CODE } from "../../data/python-default-buffer-code.ts";
import { defaultFormat } from "../output-formatter.ts";
import {
  MAX_OUTPUT_MEMORY_PARAM_DESCRIPTOR,
  TIMEOUT_SECONDS_PARAM_DESCRIPTOR,
} from "../param-descriptors.ts";
import type { TypedEngineDefinition } from "../types.ts";

type MicropythonInitParams = Omit<
  MicropythonEngineConfig,
  "allowPrivateNetwork"
>;

/** Static definition for the lazily-loaded MicroPython execution engine. */
export const micropythonEngineDefinition: TypedEngineDefinition<MicropythonInitParams> =
  {
    defaultBufferCode: PYTHON_DEFAULT_BUFFER_CODE,
    defaultInitParams: {
      maxOutputMemory: DEFAULT_MAX_OUTPUT_MEMORY_BYTES,
      timeout: 30_000,
    },
    fileExtensions: [".py"],
    id: "micropython",
    label: "MicroPython Engine",
    loadFactory: async () => {
      const { createMicropythonWorker } = await import(
        "@glyphide/micropython-engine/worker-factory"
      );
      return createMicropythonWorker;
    },
    outputFormatter: {
      format(entry) {
        const text = String(entry.data ?? "");
        switch (entry.type as string) {
          case "stdout":
            return { text, variant: "log" };
          case "stderr":
            return { text, variant: "error" };
          case "system":
            return { text, variant: "system" };
          default:
            return defaultFormat(entry);
        }
      },
    },
    paramDescriptors: [
      TIMEOUT_SECONDS_PARAM_DESCRIPTOR,
      MAX_OUTPUT_MEMORY_PARAM_DESCRIPTOR,
    ],
    supportedLanguages: ["python"],
  };
