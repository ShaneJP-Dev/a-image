/*
 * End-to-end tests: the real web app against the real API (local adapters, PGlite database).
 * Locally they reuse servers you already have running; in CI they start both.
 */
import { defineConfig, devices } from "@playwright/test";

const CI = !!process.env.CI;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: CI ? 2 : undefined,
  retries: CI ? 1 : 0,
  reporter: CI ? [["github"], ["list"]] : "list",
  use: { baseURL: "http://localhost:3000", trace: "off" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } }, testIgnore: /phone\.spec/ },
    { name: "phone", use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" }, testMatch: /phone\.spec/ },
  ],
  webServer: [
    {
      // API + worker in one process, with its own throwaway database and files.
      command: "node apps/api/dist/dev.js",
      cwd: "../..",
      url: "http://localhost:4000/healthz",
      env: { DATABASE_URL: "pglite:./.data/e2e/db", STORAGE_DIR: "./.data/e2e/files" },
      reuseExistingServer: !CI,
      timeout: 60_000,
    },
    {
      command: "npm run build && npm run start",
      url: "http://localhost:3000/rules",
      reuseExistingServer: !CI,
      timeout: 240_000,
    },
  ],
});
