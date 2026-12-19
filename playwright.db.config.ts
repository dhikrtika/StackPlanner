import { defineConfig, devices } from "@playwright/test";

// Live share-flow tests against the real Supabase project in .env.local (run with `npm run test:db`).
const PORT = 3101;

export default defineConfig({
  testDir: "tests/db",
  testMatch: "**/*.spec.ts",
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
