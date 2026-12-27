import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const fakePort = PORT + 1;
const fakeURL = `http://127.0.0.1:${fakePort}`;

export default defineConfig({
  metadata: { fakeURL },
  testDir: "tests/e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `node tests/e2e/fake-supabase.mjs ${fakePort}`,
      url: fakeURL,
      reuseExistingServer: false,
    },
    {
      command: `npm run build && npx next start -p ${PORT}`,
      url: `http://localhost:${PORT}`,
      // Never reuse a dev server that might have real database credentials.
      reuseExistingServer: false,
      env: {
        NEXT_PUBLIC_SUPABASE_URL: fakeURL,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-only",
      },
      timeout: 180_000,
    },
  ],
});
