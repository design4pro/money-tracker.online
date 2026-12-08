import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

/** The shell code of the action step with this id, as the runner receives it. */
function script(id) {
  const step = read('.github/actions/setup-playwright/action.yml')
    .split(/^    - /m)
    .find((part) => part.startsWith(`id: ${id}\n`));
  const lines = step.split('      run: |\n')[1].split('\n');
  return lines.map((line) => line.slice(8)).join('\n');
}

// A fake `pnpm` records each call. A launch probe fails until `install-deps` ran, when the OS libraries are missing.
function runStep(id, { missingLibraries = false, broken = false, version = 'Version 1.2.3' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'setup-playwright-'));
  const log = join(dir, 'calls');
  const output = join(dir, 'output');
  writeFileSync(log, '');
  writeFileSync(output, '');
  writeFileSync(
    join(dir, 'pnpm'),
    `#!/bin/sh
case "$*" in
  *--version*) echo '${version}' ;;
  *install-deps*) echo install-deps >> '${log}' ;;
  *'node -e'*)
    echo launch >> '${log}'
    ${broken ? 'exit 1' : missingLibraries ? `grep -q install-deps '${log}' || exit 1` : ':'}
    ;;
  *) echo "$*" >> '${log}' ;;
esac
`,
  );
  chmodSync(join(dir, 'pnpm'), 0o755);
  const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script(id)], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, PACKAGE: '@mt/web', GITHUB_OUTPUT: output },
  });
  const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  const outputs = readFileSync(output, 'utf8');
  rmSync(dir, { recursive: true, force: true });
  return { status: result.status, calls, outputs };
}

test('the browser cache is keyed on the Playwright version the package resolves', () => {
  assert.equal(runStep('version').outputs, 'version=1.2.3\n');
  assert.notEqual(runStep('version', { version: 'command not found' }).status, 0);
});

test('a runner that can launch Chromium downloads the browser without touching apt', () => {
  const { status, calls } = runStep('browser');
  assert.equal(status, 0);
  assert.deepEqual(calls, ['-F @mt/web exec playwright install chromium', 'launch']);
});

test('a runner missing OS libraries installs them and launches again', () => {
  const { status, calls } = runStep('browser', { missingLibraries: true });
  assert.equal(status, 0);
  assert.deepEqual(calls, ['-F @mt/web exec playwright install chromium', 'launch', 'install-deps', 'launch']);
});

test('the step fails when Chromium still cannot start after apt', () => {
  assert.notEqual(runStep('browser', { broken: true }).status, 0);
});

test('workflows install Playwright only through the caching action', () => {
  for (const name of readdirSync(new URL('.github/workflows/', root))) {
    assert.doesNotMatch(read(`.github/workflows/${name}`), /playwright install/, name);
  }
});
