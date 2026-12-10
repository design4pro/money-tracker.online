import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../e2e.mjs', import.meta.url));

// A stub `pnpm` records its arguments and the E2E_PORT it got. CI is set, so no port is looked up.
function run(args, env = { CI: '1' }) {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-'));
  try {
    writeFileSync(
      join(dir, 'pnpm'),
      '#!/bin/sh\nprintf \'%s\\n\' "$@" > "$DIR/calls"\nprintf \'%s\' "${E2E_PORT-unset}" > "$DIR/port"\nexit "${STUB_STATUS:-0}"\n',
    );
    chmodSync(join(dir, 'pnpm'), 0o755);
    const result = spawnSync('node', [script, ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        E2E_PORT: undefined,
        CI: undefined,
        ...env,
        PATH: `${dir}:${process.env.PATH}`,
        DIR: dir,
        STUB_STATUS: process.env.STUB_STATUS ?? '0',
      },
    });
    const read = (name) => {
      try {
        return readFileSync(join(dir, name), 'utf8');
      } catch {
        return null;
      }
    };
    return {
      status: result.status,
      stderr: result.stderr,
      calls: read('calls')?.trimEnd().split('\n') ?? null,
      port: read('port'),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the web run passes the escaped spec and the options to the web e2e script', () => {
  const result = run(['web', 'apps/web/e2e/auth.spec.ts', '--workers=1']);
  assert.equal(result.status, 0);
  assert.deepEqual(result.calls, ['-F', '@mt/web', 'e2e', '/e2e/auth\\.spec\\.ts$', '--workers=1']);
  assert.equal(result.port, 'unset');
});

test('the burn-in flag adds the repeat and no retries, the way the CI job runs it', () => {
  const result = run(['web', '--burn-in', 'e2e/a.spec.ts']);
  assert.deepEqual(result.calls, ['-F', '@mt/web', 'e2e', '/e2e/a\\.spec\\.ts$', '--repeat-each=5', '--retries=0']);
});

test('outside CI the script takes a port from the dev-port script and passes it as E2E_PORT', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-port-'));
  try {
    // The stub prints its arguments after a fixed port, so the role and a kept E2E_PORT show in the output.
    const devPort = join(dir, 'dev-port.mjs');
    writeFileSync(devPort, "console.log(['5123', ...process.argv.slice(2)].join(' '));\n");
    const env = { E2E_DEV_PORT_SCRIPT: devPort, E2E_ROLE: 'reviewer' };
    assert.equal(run(['web', 'e2e/a.spec.ts'], env).port, '5123 reviewer');
    assert.equal(run(['web', 'e2e/a.spec.ts'], { ...env, CI: '0' }).port, '5123 reviewer');
    assert.equal(run(['web', 'e2e/a.spec.ts'], { ...env, E2E_PORT: '5199' }).port, '5123 reviewer 5199');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the site run uses the site package', () => {
  assert.deepEqual(run(['site', 'e2e/home.spec.ts']).calls, ['-F', '@mt/site', 'e2e', '/e2e/home\\.spec\\.ts$']);
});

test('an unknown app, or a burn-in with no spec, fails without running pnpm', () => {
  for (const args of [['mobile'], [], ['web', '--burn-in']]) {
    const result = run(args);
    assert.equal(result.status, 1, args.join(' '));
    assert.equal(result.calls, null);
  }
});

test('the exit status of the Playwright run is the exit status of the script', () => {
  process.env.STUB_STATUS = '3';
  try {
    assert.equal(run(['web', 'e2e/a.spec.ts']).status, 3);
  } finally {
    delete process.env.STUB_STATUS;
  }
});
