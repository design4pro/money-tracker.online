// Runs Playwright against both builds of the site: without the demo, then with it (see playwright.config.ts).
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
for (const demo of ['false', 'true']) {
  // The second run has only the demo spec, so a filter for another file matches nothing there.
  const pass = demo === 'true' ? ['--pass-with-no-tests'] : [];
  const { status } = spawnSync('playwright', ['test', ...pass, ...args], {
    stdio: 'inherit',
    env: { ...process.env, PUBLIC_DEMO_ENABLED: demo },
  });
  if (status !== 0) process.exit(status ?? 1);
}
