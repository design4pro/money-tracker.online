import type { FullConfig } from '@playwright/test';

import { seedLocalSite } from '../scripts/local-site.mjs';

/** Runs once the dev server answers: applies the starting content, then compiles the pages before the specs. */
export default async function globalSetup(config: FullConfig) {
  const origin = config.projects[0]?.use.baseURL;
  if (!origin) throw new Error('The Playwright config has no baseURL');
  const seconds = () => ((Date.now() - Number(process.env.E2E_STARTED_AT)) / 1000).toFixed(1);

  console.log(`astro dev answered after ${seconds()} s (webServer timeout: ${config.webServer?.timeout ?? 0} ms)`);
  // Playwright passes this on to the workers; `unpublished.spec.ts` edits content with it.
  process.env.E2E_EMDASH_TOKEN = await seedLocalSite(origin);
  for (const path of ['/', '/privacy', '/terms']) await fetch(new URL(path, origin));
  console.log(`starting content applied and pages compiled after ${seconds()} s`);
}
