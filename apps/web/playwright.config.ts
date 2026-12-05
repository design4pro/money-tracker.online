import { defineConfig } from '@playwright/test';

import { isCI, resolveE2EPort, reuseE2EServer } from '@mt/shared/e2e-port';

// Local runs need their own E2E_PORT (CI defaults to 5173); the port must be in the API's TRUSTED_ORIGINS
// (apps/api/.dev.vars).
const PORT = resolveE2EPort({ pkg: '@mt/web', ciPort: 5173 });

/** Specs about what Firefox does differently, such as restoring typed text into a field on reload. */
const FIREFOX_SPECS = /\.firefox\.spec\.ts$/;
const CI = isCI();

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: FIREFOX_SPECS,
      // Lets a machine with a preinstalled browser skip `playwright install`.
      use: {
        browserName: 'chromium',
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
      },
    },
    // Opt-in, so the default run (and CI, which installs Chromium only) stays on Chromium:
    // `E2E_FIREFOX=1 E2E_PORT=<port> pnpm -F @mt/web e2e --project firefox` (no `--`), after
    // `playwright install firefox` or with PLAYWRIGHT_FIREFOX_PATH set to a Firefox build Playwright can drive.
    ...(process.env.E2E_FIREFOX
      ? [
          {
            name: 'firefox',
            testMatch: FIREFOX_SPECS,
            use: {
              browserName: 'firefox' as const,
              launchOptions: { executablePath: process.env.PLAYWRIGHT_FIREFOX_PATH || undefined },
            },
          },
        ]
      : []),
  ],
  // Applies the migrations to the same local D1 state `vite dev` uses, then serves web + API workers.
  webServer: {
    command: `pnpm db:migrate && pnpm exec vite dev --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/login`,
    // Fails on a busy port unless E2E_REUSE_SERVER=1 (local only) allows a server the caller started itself.
    reuseExistingServer: reuseE2EServer(),
    timeout: 120_000,
  },
});
