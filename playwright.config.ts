import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  workers: 1,
  timeout: 90000,
  expect: { timeout: 20000 },
  use: {
    ignoreHTTPSErrors: true,
    baseURL: "https://127.0.0.1:48231",
    channel: process.env.CI ? undefined : "chrome",
    launchOptions: {
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
      ],
    },
  },
  globalSetup: "./tests/browser-server.ts",
});
