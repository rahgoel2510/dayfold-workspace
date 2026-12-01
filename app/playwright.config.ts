import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 4173);
const LOCAL_PORT = Number(process.env.E2E_LOCAL_PORT ?? 4174);

/** Browser end-to-end tests run against the production build, served by `vite preview`. */
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "e2e-report" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
      testIgnore: /local-server.spec.ts/,
    },
    {
      name: "local-server",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        baseURL: `http://localhost:${LOCAL_PORT}`,
      },
      testMatch: /local-server.spec.ts/,
    },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /responsive\.spec\.ts/ },
  ],
  webServer: [
    {
      command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
    {
      command: `npm run build -w @dayfold/server && node server/build/e2e-server.js`,
      url: `http://localhost:${LOCAL_PORT}/healthz`,
      env: { DAYFOLD_PORT: String(LOCAL_PORT) },
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
});
