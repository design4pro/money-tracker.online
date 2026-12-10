import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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

function e2e({
  event = 'pull_request',
  base = 'develop',
  app = 'true',
  web = 'success',
  site = 'success',
  burnIn = 'success',
} = {}) {
  const env = {
    ...process.env,
    CHANGES: 'success',
    EVENT: event,
    BASE: base,
    APP: app,
    WEB: web,
    SITE: site,
    BURN_IN: burnIn,
  };
  return spawnSync('bash', ['-e', '-c', gateScript], { env, encoding: 'utf8' }).status;
}

test('the e2e check waits for the burn-in job and reads its result', () => {
  assert.match(gate, /needs: \[changes, e2e-web, e2e-web-burn-in, e2e-site\]/);
  assert.match(gate, /BURN_IN: \$\{\{ needs\.e2e-web-burn-in\.result \}\}/);
  assert.match(gate, /EVENT: \$\{\{ github\.event_name \}\}/);
  assert.match(gate, /BASE: \$\{\{ github\.base_ref \}\}/);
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

test('the burn-in job skips a pull request into main', () => {
  assert.match(
    job('e2e-web-burn-in'),
    /\n {4}if: github\.event_name == 'pull_request' && github\.base_ref != 'main' && needs\.changes\.outputs\.app == 'true'\n/,
  );
});

test('on a pull request into main the burn-in job must have skipped, and the other e2e jobs still count', () => {
  assert.equal(e2e({ base: 'main', burnIn: 'skipped' }), 0);
  for (const burnIn of ['success', 'failure', 'cancelled']) assert.equal(e2e({ base: 'main', burnIn }), 1, burnIn);
  assert.equal(e2e({ base: 'main', web: 'failure', burnIn: 'skipped' }), 1);
  assert.equal(e2e({ base: 'main', site: 'skipped', burnIn: 'skipped' }), 1);
});

// Runs the burn-in step in a throwaway repository: `base` is committed, then `change` is applied on top, and a stub
// `pnpm` records the arguments it gets.
const burnInScript = (job('e2e-web-burn-in').split('        run: |\n')[1] ?? '')
  .split(/\n(?! {10}|\n)/)[0]
  .split('\n')
  .map((line) => line.slice(10))
  .join('\n');

function burnIn({ base = [], change = [], remove = [] }) {
  const root = mkdtempSync(join(tmpdir(), 'burn-in-'));
  const repo = join(root, 'repo');
  const calls = join(root, 'calls');
  const git = (...args) => {
    const run = spawnSync('git', ['-c', 'user.name=ci', '-c', 'user.email=ci@example.com', ...args], {
      cwd: repo,
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  const commit = (files, content) => {
    for (const file of files) {
      mkdirSync(dirname(join(repo, file)), { recursive: true });
      writeFileSync(join(repo, file), `${content}\n`);
    }
    git('add', '--all');
    git('commit', '--allow-empty', '--message', content);
    return git('rev-parse', 'HEAD');
  };

  try {
    mkdirSync(repo);
    git('init', '--quiet');
    const baseSha = commit(base, 'base');
    for (const file of remove) rmSync(join(repo, file));
    const headSha = commit(change, 'head');

    const stub = join(root, 'pnpm');
    writeFileSync(stub, '#!/bin/sh\nprintf \'%s\\n\' "$@" > "$CALLS"\n');
    chmodSync(stub, 0o755);
    const env = {
      ...process.env,
      PATH: `${root}:${process.env.PATH}`,
      CALLS: calls,
      BASE_SHA: baseSha,
      HEAD_SHA: headSha,
    };
    const run = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', burnInScript], {
      cwd: repo,
      env,
      encoding: 'utf8',
    });
    return {
      status: run.status,
      args: existsSync(calls) ? readFileSync(calls, 'utf8').trimEnd().split('\n') : null,
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// The step hands the changed spec files to the `e2e:web:burn-in` script, which escapes them and adds the repeat flags
// (scripts/ci/e2e-args.test.mjs).
const burnInScriptName = 'e2e:web:burn-in';

test('the burn-in repeats the spec files the pull request changes, and no spec that only imports a changed file', () => {
  const run = burnIn({
    base: ['apps/web/e2e/auth.spec.ts', 'apps/web/e2e/tags.spec.ts', 'apps/web/e2e/helpers.ts'],
    change: ['apps/web/e2e/tags.spec.ts', 'apps/web/e2e/new.spec.ts', 'apps/web/e2e/helpers.ts'],
  });
  assert.deepEqual(run, {
    status: 0,
    args: [burnInScriptName, 'apps/web/e2e/new.spec.ts', 'apps/web/e2e/tags.spec.ts'],
  });
});

test('the burn-in passes without running tests when no web spec changed', () => {
  const run = burnIn({
    base: ['apps/web/e2e/helpers.ts'],
    // Firefox specs belong to no project CI runs.
    change: ['apps/web/e2e/helpers.ts', 'apps/web/e2e/budget.firefox.spec.ts', 'apps/site/e2e/home.spec.ts'],
  });
  assert.deepEqual(run, { status: 0, args: null });
});

test('a deleted spec is not passed, and a renamed one is passed under its new name', () => {
  const deleted = ['apps/web/e2e/gone.spec.ts', 'apps/web/e2e/old.spec.ts'];
  assert.deepEqual(burnIn({ base: deleted, remove: [deleted[0]] }), { status: 0, args: null });
  assert.deepEqual(burnIn({ base: deleted, remove: deleted, change: ['apps/web/e2e/renamed.spec.ts'] }), {
    status: 0,
    args: [burnInScriptName, 'apps/web/e2e/renamed.spec.ts'],
  });
});

test('a spec file name reaches Playwright as one literal argument, never as shell code', () => {
  const run = burnIn({ change: ['apps/web/e2e/a (1) $(touch pwned);[x]+.spec.ts'] });
  assert.deepEqual(run, {
    status: 0,
    args: [burnInScriptName, 'apps/web/e2e/a (1) $(touch pwned);[x]+.spec.ts'],
  });
});
