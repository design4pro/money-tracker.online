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

// Runs the "Check API config" and "Check site config" steps of each deploy workflow as CI does, with the wrangler of
// apps/api reading the checked-in configs. The bundles are stubs: the check reads the config, not the code. No token,
// no network.
const repo = fileURLToPath(new URL('../../', import.meta.url));
const wrangler = dirname(createRequire(join(repo, 'apps/api/package.json')).resolve('wrangler/package.json'));
const read = (path) => readFileSync(join(repo, path), 'utf8');

function checkConfig(target, step, setup) {
  const workflow = read(`.github/workflows/deploy-${target}.yml`);
  const [head, rest] = workflow.split('      CHECK_DEPLOY_CONFIG: |\n');
  const [script, steps] = rest.split('\n    steps:');
  const code = script
    .split('\n')
    .map((line) => line.slice(8))
    .join('\n');
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'deploy-config-')));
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
  const checkStep = steps.split('\n      - ').find((s) => s.startsWith(`name: Check ${step} config (${target})\n`));
  assert.ok(checkStep, `deploy-${target}.yml has no ${step} config check`);
  const write = (path, content) => {
    mkdirSync(dirname(join(temp, path)), { recursive: true });
    writeFileSync(join(temp, path), content);
  };
  try {
    for (const dir of ['wrangler/node_modules', 'wrangler-cwd']) mkdirSync(join(temp, dir), { recursive: true });
    symlinkSync(wrangler, join(temp, 'wrangler/node_modules/wrangler'));
    setup({ write, workspace });
    return spawnSync(process.execPath, ['-e', code], {
      cwd: join(temp, 'wrangler-cwd'),
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        RUNNER_TEMP: temp,
        GITHUB_WORKSPACE: workspace,
        ...variables(head.slice(head.indexOf('\n  deploy:')), 6),
        ...variables(checkStep, 10),
      },
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const checkApiConfig = (target, edit = (text) => text) =>
  checkConfig(target, 'API', ({ write, workspace }) => {
    write('build/api/dist/index.js', '');
    cpSync(join(repo, 'packages/db/migrations'), join(workspace, 'packages/db/migrations'), { recursive: true });
    write('workspace/apps/api/wrangler.jsonc', edit(read('apps/api/wrangler.jsonc')));
  });

// These checked-in configs use full-line comments and trailing commas, not arbitrary JSONC syntax.
const jsonc = (path) =>
  JSON.parse(
    read(path)
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/,(\s*[}\]])/g, '$1'),
  );

// The config `astro build` writes to dist/server/wrangler.json: apps/site/wrangler.jsonc flattened to the target
// environment, plus what the adapter adds (the built entry, the assets directory, `previews` and a migrations_dir).
function builtSiteConfig(target) {
  const { env, $schema: _schema, ...top } = jsonc('apps/site/wrangler.jsonc');
  const flat = target === 'staging' ? { ...top, ...env.staging, targetEnvironment: 'staging' } : top;
  return {
    ...flat,
    main: 'entry.mjs',
    no_bundle: true,
    rules: [{ type: 'ESModule', globs: ['**/*.js', '**/*.mjs'] }],
    assets: { binding: 'ASSETS', directory: '../client' },
    d1_databases: flat.d1_databases.map((db) => ({ ...db, migrations_dir: '../../migrations' })),
    previews: { kv_namespaces: [{ binding: 'SESSION' }] },
  };
}

const checkSiteConfig = (target, edit = () => {}) =>
  checkConfig(target, 'site', ({ write, workspace }) => {
    mkdirSync(join(workspace, 'apps/site'), { recursive: true });
    write('workspace/apps/site/wrangler.jsonc', read('apps/site/wrangler.jsonc'));
    write('build/site/dist/server/entry.mjs', '');
    write('build/site/dist/client/index.html', '');
    const config = builtSiteConfig(target);
    edit(config);
    write('build/site/dist/server/wrangler.json', JSON.stringify(config));
  });

const rejects = (result, message, what) => {
  assert.equal(result.status, 1, `${what}\n${result.stdout}${result.stderr}`);
  assert.match(result.stdout, message, what);
};

const databases = {
  app: {
    production: { database_name: 'money-tracker', database_id: '85abc119-3413-48ba-99b7-3b30ef984cbd' },
    staging: { database_name: 'money-tracker-staging', database_id: '2571bef7-9069-4260-af38-431a361e1679' },
  },
  site: {
    production: { database_name: 'money-tracker-site', database_id: '8bcddc78-8a7c-4c6a-8592-7f79f0d7c0e6' },
    staging: { database_name: 'money-tracker-site-staging', database_id: 'e14f9b50-8728-4f52-a7c0-0bcd9a01d26c' },
  },
};
const buckets = { production: 'money-tracker-site-media', staging: 'money-tracker-site-staging-media' };
const sessions = { production: '79ec6b991f3845a7b4743a4adc763dfd', staging: 'f5c974eb252e4dfaae4552503e079da0' };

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

  test(`${target} deploy check accepts the built site config, with its database, bucket and cron`, () => {
    const result = checkSiteConfig(target);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  test(`${target} site check rejects every database but its own, by id and by name`, () => {
    const own = databases.site[target];
    const other = databases.site[target === 'staging' ? 'production' : 'staging'];
    for (const foreign of [...Object.values(databases.app), other]) {
      for (const [db, message] of [
        [foreign, /database_id .* is not/],
        [{ ...own, database_id: foreign.database_id }, /database_id .* is not/],
        [{ ...own, database_name: foreign.database_name }, /database_name .* is not/],
      ]) {
        const result = checkSiteConfig(target, (config) => (config.d1_databases = [{ binding: 'DB', ...db }]));
        rejects(result, message, JSON.stringify(db));
        // A second binding next to the site's own database is no way in either.
        const second = checkSiteConfig(target, (config) => config.d1_databases.push({ binding: 'APP', ...db }));
        rejects(second, message, JSON.stringify(db));
      }
    }
  });

  test(`${target} API check rejects the site databases, by id and by name`, () => {
    const own = databases.app[target];
    for (const site of Object.values(databases.site)) {
      for (const [from, to, message] of [
        [own.database_id, site.database_id, /database_id .* is not/],
        [
          `"database_name": "${own.database_name}"`,
          `"database_name": "${site.database_name}"`,
          /database_name .* is not/,
        ],
      ]) {
        const result = checkApiConfig(target, (text) => text.replaceAll(from, to));
        rejects(result, message, to);
      }
    }
  });

  test(`${target} web check accepts no D1 database`, () => {
    for (const db of [databases.app[target], databases.site[target]]) {
      const result = checkConfig(target, 'web', ({ write, workspace }) => {
        mkdirSync(join(workspace, 'apps/web'), { recursive: true });
        write('workspace/apps/web/wrangler.jsonc', read('apps/web/wrangler.jsonc'));
        write('build/web/dist/server/index.js', '');
        write(
          'build/web/dist/server/wrangler.json',
          JSON.stringify({
            name: target === 'staging' ? 'money-tracker-web-staging' : 'money-tracker-web',
            ...(target === 'staging' ? { targetEnvironment: 'staging' } : {}),
            compatibility_date: '2026-08-01',
            main: 'index.js',
            no_bundle: true,
            d1_databases: [{ binding: 'DB', ...db }],
          }),
        );
      });
      rejects(result, /database_id .* is not/, db.database_name);
    }
  });

  test(`${target} site check rejects an R2 bucket other than its own`, () => {
    const other = buckets[target === 'staging' ? 'production' : 'staging'];
    for (const [bucket, message] of [
      [{ bucket_name: 'unknown-bucket' }, /bucket_name "unknown-bucket" is not/],
      [{ bucket_name: other }, /bucket_name .* is not/],
      // Without a name wrangler would provision a bucket on deploy.
      [{}, /bucket_name "undefined" is not/],
      [{ bucket_name: buckets[target], jurisdiction: 'eu' }, /"jurisdiction" is set; this check does not know it/],
      [{ bucket_name: buckets[target], preview_bucket_name: other }, /"preview_bucket_name" is set/],
    ]) {
      const result = checkSiteConfig(target, (config) => (config.r2_buckets = [{ binding: 'MEDIA', ...bucket }]));
      rejects(result, message, JSON.stringify(bucket));
    }
  });

  test(`${target} API check rejects an unknown R2 bucket`, () => {
    const result = checkApiConfig(target, (text) =>
      text.replaceAll(
        '"d1_databases": [',
        '"r2_buckets": [{ "binding": "MEDIA", "bucket_name": "unknown-bucket" }],\n"d1_databases": [',
      ),
    );
    rejects(result, /bucket_name "unknown-bucket" is not/, 'API R2');
  });

  test(`${target} site check refuses D1 and R2 in previews and a foreign preview namespace`, () => {
    for (const [previews, message] of [
      // Production ids and the target's own alike: the adapter generates neither key.
      [{ d1_databases: [{ binding: 'DB', ...databases.app.production }] }, /previews: "d1_databases" is set/],
      [{ d1_databases: [{ binding: 'DB', ...databases.site.production }] }, /previews: "d1_databases" is set/],
      [{ d1_databases: [{ binding: 'DB', ...databases.site[target] }] }, /previews: "d1_databases" is set/],
      [{ r2_buckets: [{ binding: 'MEDIA', bucket_name: buckets.production }] }, /previews: "r2_buckets" is set/],
      [
        { kv_namespaces: [{ binding: 'SESSION', id: sessions[target === 'staging' ? 'production' : 'staging'] }] },
        /preview KV binding SESSION: id .* is not/,
      ],
    ]) {
      const result = checkSiteConfig(target, (config) => Object.assign(config.previews, previews));
      rejects(result, message, JSON.stringify(previews));
    }
  });
}
