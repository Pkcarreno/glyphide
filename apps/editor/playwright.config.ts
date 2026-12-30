import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  fullyParallel: true,
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  reporter: [
    ["list"],
    ["json", { outputFile: "e2e/.playwright-results.json" }],
  ],
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  timeout: 60_000,
  use: {
    baseURL: "http://127.0.0.1:4173",
    viewport: { height: 720, width: 1280 },
  },
  webServer: {
    command:
      "./node_modules/.bin/vite preview --port 4173 --host 127.0.0.1 --strictPort",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
    url: "http://127.0.0.1:4173",
  },
  workers: process.env.CI ? 4 : 1,
});
