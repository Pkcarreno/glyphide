import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    passWithNoTests: false,
    projects: [
      {
        test: {
          environment: "happy-dom",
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
          maxWorkers: 2,
          name: "security",
          passWithNoTests: false,
          pool: "forks",
          sequence: {
            concurrent: false,
            groupOrder: 1,
          },
          teardownTimeout: 5000,
          testTimeout: 20_000,
        },
      },
    ],
    reporters: process.env.CI ? ["default", "github-actions"] : ["default"],
  },
});
