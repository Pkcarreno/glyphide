import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

const NODE_UNIT_FILES = [
  "src/core/data/quickjs-default-buffer-code.test.ts",
  "src/core/engine/output-formatter.test.ts",
  "src/core/engine/registry.test.ts",
  "src/core/models/overlay.test.ts",
  "src/core/models/session.test.ts",
  "src/core/shortcuts/registry.test.ts",
  "src/helpers/format-compact-count.test.ts",
  "src/helpers/format-output-metrics.test.ts",
  "src/helpers/virtual-list-layout.test.ts",
];

// Files that call vi.mock/vi.resetModules/vi.stubGlobal/vi.stubEnv or mutate shared browser globals need isolation.
const ISOLATED_FILES = [
  "src/components/organisms/**/*.{test,spec}.{ts,tsx}",
  "src/components/pages/**/*.{test,spec}.{ts,tsx}",
  "src/components/atoms/CodeField/CodeField.test.tsx",
  "src/components/atoms/Dropdown.test.tsx",
  "src/components/molecules/EngineStatusIndicator.test.tsx",
  "src/components/molecules/OverlayDialog.test.tsx",
  "src/components/templates/WorkspaceLayout.test.tsx",
  "src/core/adapters/**/*.{test,spec}.{ts,tsx}",
  "src/core/context.test.tsx",
  "src/core/editor-core.test.ts",
  "src/core/models/settings.test.ts",
  "src/core/pwa-registration.test.tsx",
  "src/helpers/create-floating-anchor.test.tsx",
  "src/helpers/create-virtual-keyboard-open.test.ts",
  "src/helpers/perf-marks.test.ts",
];

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      css: false,
      projects: [
        {
          extends: true,
          test: {
            environment: "node",
            include: NODE_UNIT_FILES,
            isolate: false,
            name: "node",
            pool: "threads",
            setupFiles: [],
          },
        },
        {
          extends: true,
          test: {
            environment: "happy-dom",
            exclude: [...NODE_UNIT_FILES, ...ISOLATED_FILES],
            include: ["src/**/*.{test,spec}.{ts,tsx}"],
            isolate: false,
            name: "dom",
            pool: "threads",
            setupFiles: ["src/test-setup.ts"],
          },
        },
        {
          extends: true,
          test: {
            environment: "happy-dom",
            include: ISOLATED_FILES,
            isolate: true,
            name: "isolated",
            pool: "vmThreads",
            setupFiles: ["src/test-setup.ts"],
          },
        },
      ],
    },
  })
);
