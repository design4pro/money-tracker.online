import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { copyDevVars, setupSteps } from '../setup-worktree.mjs';

// A throwaway git repository that ignores apps/api/.dev.vars and has the example next to it.
function repo() {
  const root = mkdtempSync(join(tmpdir(), 'setup-worktree-'));
  assert.equal(spawnSync('git', ['init', '--quiet'], { cwd: root }).status, 0);
  mkdirSync(join(root, 'apps/api'), { recursive: true });
  writeFileSync(join(root, '.gitignore'), '.dev.vars\n');
  writeFileSync(join(root, 'apps/api/.dev.vars.example'), 'EXAMPLE=1\n');
  return root;
}

test('.dev.vars is copied from the example when it is missing', () => {
  const root = repo();
  try {
    assert.equal(copyDevVars(root), 'created');
    assert.equal(readFileSync(join(root, 'apps/api/.dev.vars'), 'utf8'), 'EXAMPLE=1\n');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('an existing .dev.vars is kept as it is, so a second run changes nothing', () => {
  const root = repo();
  try {
    writeFileSync(join(root, 'apps/api/.dev.vars'), 'MINE=1\n');
    assert.equal(copyDevVars(root), 'kept');
    assert.equal(readFileSync(join(root, 'apps/api/.dev.vars'), 'utf8'), 'MINE=1\n');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('.dev.vars is not written where git does not ignore it', () => {
  const root = repo();
  try {
    writeFileSync(join(root, '.gitignore'), '');
    assert.throws(() => copyDevVars(root), /not git-ignored/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the commands are the frozen install and the Playwright browser install, which is skipped with a Chromium path', () => {
  assert.deepEqual(setupSteps({}), [
    ['pnpm', 'install', '--frozen-lockfile'],
    ['pnpm', '-F', '@mt/web', 'exec', 'playwright', 'install', 'chromium'],
  ]);
  assert.deepEqual(setupSteps({ PLAYWRIGHT_CHROMIUM_PATH: '/usr/bin/chromium' }), [
    ['pnpm', 'install', '--frozen-lockfile'],
  ]);
});
