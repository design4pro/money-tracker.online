import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

/** The text of one job in ci.yml, from its key to the next job or comment at the same depth. */
const job = (name) => ci.split(`\n  ${name}:\n`)[1]?.split(/\n(?= {2}\S)/)[0] ?? '';

test('the check job runs `pnpm check`, which covers format, lint, types and both test suites', () => {
  const runs = [...job('check').matchAll(/- run: (.+)/g)].map((match) => match[1]);
  assert.deepEqual(runs, ['pnpm install --frozen-lockfile', 'pnpm check']);
  assert.deepEqual(scripts.check.split(' && '), [
    'pnpm format:check',
    'pnpm lint',
    'pnpm typecheck',
    'pnpm test',
    'pnpm test:ci',
  ]);
});

// Runs the inline script of the required `e2e` check with the job results it would be given.
const gate = job('e2e');
const gateScript = gate
  .split('        run: |\n')[1]
  .split('\n')
  .map((line) => line.slice(10))
  .join('\n');

function e2e({ event = 'pull_request', app = 'true', web = 'success', site = 'success', burnIn = 'success' } = {}) {
  const env = { ...process.env, CHANGES: 'success', EVENT: event, APP: app, WEB: web, SITE: site, BURN_IN: burnIn };
  return spawnSync('bash', ['-e', '-c', gateScript], { env, encoding: 'utf8' }).status;
}

test('the e2e check waits for the burn-in job and reads its result', () => {
  assert.match(gate, /needs: \[changes, e2e-web, e2e-web-burn-in, e2e-site\]/);
  assert.match(gate, /BURN_IN: \$\{\{ needs\.e2e-web-burn-in\.result \}\}/);
  assert.match(gate, /EVENT: \$\{\{ github\.event_name \}\}/);
});

test('on a pull request that changes the app, the burn-in job must succeed', () => {
  assert.equal(e2e(), 0);
  for (const burnIn of ['failure', 'cancelled', 'skipped']) assert.equal(e2e({ burnIn }), 1, burnIn);
});

test('a skipped burn-in passes on a push and on a pull request that leaves the app alone', () => {
  assert.equal(e2e({ event: 'push', burnIn: 'skipped' }), 0);
  assert.equal(e2e({ app: 'false', web: 'skipped', site: 'skipped', burnIn: 'skipped' }), 0);
  assert.equal(e2e({ event: 'push', web: 'failure', burnIn: 'skipped' }), 1);
});
