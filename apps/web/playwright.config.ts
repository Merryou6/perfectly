import { defineConfig } from "@playwright/test";

const url = process.env.PERFECTLY_E2E_URL ?? "http://127.0.0.1:10186";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: url,
    channel: process.env.PERFECTLY_E2E_CHANNEL || undefined,
    trace: "retain-on-failure",
    launchOptions: { executablePath: process.env.PERFECTLY_E2E_EXECUTABLE || undefined },
  },
  webServer: process.env.PERFECTLY_E2E_URL ? undefined : {
    command: "pnpm dev:mock",
    env: { PERFECTLY_WEB_PORT: "10186" },
    url,
    timeout: 120_000,
  },
});
