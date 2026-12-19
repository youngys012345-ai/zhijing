import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e/visual",
  outputDir: "./test-results/public-deployment",
  testMatch: "public-deployment.spec.ts",
  fullyParallel: false,
  workers: 1,
  reporter: "line",
  use: {
    baseURL: process.env.ZHIJING_PUBLIC_BASE_URL ?? "https://www.jobwindmark.bond",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
  },
});
