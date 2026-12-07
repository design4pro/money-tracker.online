import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Runs the "Check API config" step of each deploy workflow as CI does, with the wrangler of apps/api reading
// apps/api/wrangler.jsonc. The bundle is a stub: the check reads the config, not the code. No token, no network.
const repo = fileURLToPath(new URL('../../', import.meta.url));
const wrangler = dirname(createRequire(join(repo, 'apps/api/package.json')).resolve('wrangler/package.json'));

function checkApiConfig(target, edit = (text) => text) {
  const workflow = readFileSync(join(repo, `.github/workflows/deploy-${target}.yml`), 'utf8');
  const [head, rest] = workflow.split('      CHECK_DEPLOY_CONFIG: |\n');
  const [script, steps] = rest.split('\n    steps:');
  const code = script
    .split('\n')
    .map((line) => line.slice(8))
    .join('\n');
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'deploy-api-config-')));
  const workspace = join(temp, 'workspace');
  const variables = (text, indent) =>
    Object.fromEntries(
      [...text.matchAll(new RegExp(`^ {${indent}}([A-Z0-9_]+): (.+)$`, 'gm'))].map(([, name, value]) => [
        name,
        value
          .replace(/^'(.*)'$/, '$1')
          .replace('${{ github.workspace }}', workspace)
          .replace('${{ runner.temp }}', temp),
      ]),
    );
  const step = steps.split('\n      - ').find((s) => s.startsWith(`name: Check API config (${target})\n`));
  assert.ok(step, `deploy-${target}.yml has no API config check`);
  try {
    for (const dir of ['workspace/apps/api', 'wrangler/node_modules', 'wrangler-cwd', 'build/api/dist']) {
      mkdirSync(join(temp, dir), { recursive: true });
    }
    symlinkSync(wrangler, join(temp, 'wrangler/node_modules/wrangler'));
    writeFileSync(join(temp, 'build/api/dist/index.js'), '');
    cpSync(join(repo, 'packages/db/migrations'), join(workspace, 'packages/db/migrations'), { recursive: true });
    writeFileSync(
      join(workspace, 'apps/api/wrangler.jsonc'),
      edit(readFileSync(join(repo, 'apps/api/wrangler.jsonc'), 'utf8')),
    );
    return spawnSync(process.execPath, ['-e', code], {
      cwd: join(temp, 'wrangler-cwd'),
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        RUNNER_TEMP: temp,
        GITHUB_WORKSPACE: workspace,
        ...variables(head.slice(head.indexOf('\n  deploy:')), 6),
        ...variables(step, 10),
      },
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

for (const target of ['staging', 'production']) {
  test(`${target} deploy check accepts the checked-in API config`, () => {
    const result = checkApiConfig(target);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  test(`${target} deploy check allows only a numeric cpu_ms under limits`, () => {
    for (const [limits, message] of [
      ['{ "cpu_ms": 300000, "subrequests": 50000 }', /limits: "subrequests" is set; this check does not know it/],
      ['{}', /limits\.cpu_ms is not a number/],
      // Wrangler itself refuses a value of another type, before the check reaches its keys.
      ['{ "cpu_ms": "300000" }', /wrangler rejects .*limits\.cpu_ms/],
    ]) {
      const result = checkApiConfig(target, (text) => text.replaceAll('{ "cpu_ms": 300000 }', limits));
      assert.equal(result.status, 1, limits);
      assert.match(result.stdout, message);
    }
  });
}
