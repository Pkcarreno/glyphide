import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    maxWorkers: 4,
    passWithNoTests: false,
    projects: [
      {
        test: {
          environment: "node",
          exclude: ["src/security/**"],
          include: ["src/**/*.spec.ts"],
          name: "integration",
        },
      },
      {
        test: {
          environment: "node",
          fileParallelism: true,
          hookTimeout: 20_000,
          include: ["src/security/**/*.security.spec.ts"],
          name: "security",
          passWithNoTests: false,
          pool: "forks",
          sequence: {
            concurrent: false,
          },
          teardownTimeout: 5000,
          testTimeout: 20_000,
        },
      },
    ],
    reporters: process.env.CI ? ["default", "github-actions"] : ["default"],
  },
});
