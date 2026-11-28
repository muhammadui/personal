import { defineConfig, devices } from "@playwright/test"

/**
 * End-to-end tests against the full local stack: Vite (5173) proxying to wrangler dev (8787)
 * with Docker Postgres. Start Postgres first: `pnpm db:up && pnpm db:migrate`.
 */
// Ports can be moved (E2E_API_PORT, E2E_APP_PORT) when another project already uses 8787 or 5173:
// reusing a stranger's server on those ports makes every test time out.
const apiPort = process.env.E2E_API_PORT ?? "8787"
const appPort = process.env.E2E_APP_PORT ?? "5173"

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: false,
  use: { baseURL: `http://localhost:${appPort}`, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    { command: `pnpm --filter api exec wrangler dev --port ${apiPort} --local-upstream localhost:${appPort} --var APP_URL:http://localhost:${appPort} --var DEV_TRUSTED_ORIGINS:http://localhost:${appPort}`, url: `http://localhost:${apiPort}/api/health`, reuseExistingServer: true, timeout: 120_000 },
    {
      command: `pnpm --filter app exec vite --port ${appPort} --strictPort`,
      url: `http://localhost:${appPort}`,
      reuseExistingServer: true,
      timeout: 120_000,
      env: { API_PROXY_TARGET: `http://localhost:${apiPort}` },
    },
  ],
})
