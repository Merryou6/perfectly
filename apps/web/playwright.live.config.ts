import { defineConfig } from "@playwright/test";

const url = "http://127.0.0.1:10187";
export default defineConfig({
  testDir: "./tests/live",
  workers: 1,
  use: {
    baseURL: url,
    launchOptions: { executablePath: process.env.PERFECTLY_E2E_EXECUTABLE || undefined },
  },
  webServer: {
    command: "node tests/live/static-server.cjs",
    url,
    timeout: 30_000,
  },
});
