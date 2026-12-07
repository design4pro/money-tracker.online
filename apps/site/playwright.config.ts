import { defineConfig } from '@playwright/test';

import { isCI, resolveE2EPort, reuseE2EServer } from '@mt/shared/e2e-port';

// Local runs need their own E2E_PORT; CI defaults to 4321.
const PORT = resolveE2EPort({ pkg: '@mt/site', ciPort: 4321 });
const CI = isCI();

export default defineConfig({
  testDir: './e2e',
  // The other specs describe the site without the demo; `scripts/e2e.mjs` runs both builds.
  testMatch: process.env.PUBLIC_DEMO_ENABLED === 'true' ? 'demo.spec.ts' : '**/*.spec.ts',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    // Lets a machine with a preinstalled browser skip `playwright install`.
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: `pnpm exec astro dev --port ${PORT} --ignore-lock`,
    url: `http://localhost:${PORT}/`,
    // Fails on a busy port unless E2E_REUSE_SERVER=1 (local only) allows a server the caller started itself.
    reuseExistingServer: reuseE2EServer(),
    timeout: 120_000,
  },
});
