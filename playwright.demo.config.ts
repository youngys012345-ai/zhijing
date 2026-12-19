import { defineConfig, devices } from "@playwright/test";

const port = 3010;

export default defineConfig({
  testDir: "./tests/e2e/visual",
  outputDir: "./test-results/demo",
  testMatch: "demo-login.spec.ts",
  fullyParallel: false,
  workers: 1,
  reporter: "line",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: `node node_modules/vinext/dist/cli.js start --host 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    env: {
      PORT: String(port),
      DEMO_AUTH_ENABLED: "true",
      DEMO_ACCESS_CODE: "visual-test-access-code",
      DEMO_SESSION_SECRET: "visual-test-session-secret-32-characters",
    },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
