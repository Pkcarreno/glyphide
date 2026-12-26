import { defineConfig } from "vitest/config";

export default defineConfig({
  build: {
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
    },
    rollupOptions: {
      external: [
        "@glyphide/rpc-protocol",
        "@glyphide/orchestrator",
        "quickjs-wasi",
        "quickjs-wasi/quickjs.wasm",
      ],
    },
    target: "esnext",
  },
  test: {
    include: ["src/**/*.spec.ts", "worker/**/*.spec.ts"],
  },
});
