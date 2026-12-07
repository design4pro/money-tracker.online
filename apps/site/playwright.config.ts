import { defineConfig } from '@playwright/test';

import { isCI, resolveE2EPort, reuseE2EServer } from '@mt/shared/e2e-port';

// Local runs need their own E2E_PORT; CI defaults to 4321.
const PORT = resolveE2EPort({ pkg: '@mt/site', ciPort: 4321 });
const CI = isCI();
// `e2e/global-setup.ts` reports how long the cold start took.
process.env.E2E_STARTED_AT ??= String(Date.now());

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  projects: [
    {
      name: 'site',
      // `scripts/e2e.mjs` runs both builds. `home.spec.ts` describes the home page without the demo.
      testMatch:
        process.env.PUBLIC_DEMO_ENABLED === 'true'
          ? ['cms.spec.ts', 'demo.spec.ts', 'header-footer.spec.ts', 'legal.spec.ts']
          : '**/*.spec.ts',
      testIgnore: 'editing.spec.ts',
    },
    { name: 'editing', testMatch: 'editing.spec.ts', dependencies: ['site'] },
  ],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    // Lets a machine with a preinstalled browser skip `playwright install`.
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
  },
  webServer: {
    // Every run starts from an empty local database; the global setup seeds it. The wipe is here because Playwright
    // starts the server before the global setup. A reused server keeps its database.
    command: `node scripts/wipe-local-state.mjs && pnpm exec astro dev --port ${PORT} --ignore-lock`,
    // A static file: the pages answer 503 until the global setup has seeded the database.
    url: `http://localhost:${PORT}/favicon.svg`,
    // Fails on a busy port unless E2E_REUSE_SERVER=1 (local only) allows a server the caller started itself.
    reuseExistingServer: reuseE2EServer(),
    timeout: 120_000,
  },
});
