import { defineConfig, devices } from "@playwright/test";

// With Supabase variables set (and a build made with them) the signed-in tests run; otherwise the demo tests.
export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:3000", trace: "retain-on-failure" },
  projects: [{ name: "mobile", use: { ...devices["Pixel 7"] } }],
  webServer: { command: "npm run start -- --port 3000", url: "http://127.0.0.1:3000/login", reuseExistingServer: false },
});
