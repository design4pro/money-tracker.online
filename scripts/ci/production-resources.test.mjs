import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
// These checked-in configs use full-line comments and trailing commas, not arbitrary JSONC syntax.
const config = (path) =>
  JSON.parse(
    read(path)
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/,(\s*[}\]])/g, '$1'),
  );
const api = config('apps/api/wrangler.jsonc');
const web = config('apps/web/wrangler.jsonc');
const site = config('apps/site/wrangler.jsonc');
const workflow = read('.github/workflows/deploy-production.yml');
const approved = {
  d1: '85abc119-3413-48ba-99b7-3b30ef984cbd',
  session: '79ec6b991f3845a7b4743a4adc763dfd',
  origin: 'https://app.money-tracker.online',
};
const stagingWorkflow = read('.github/workflows/deploy-staging.yml');
const allowlist = (name, text = workflow) => {
  const match = text.match(new RegExp(`^ {6}${name}:\\s*(.*?)\\s*(?:#.*)?$`, 'm'));
  assert.ok(match, `missing ${name}`);
  return match[1]
    .replace(/^(['"])(.*)\1$/, '$2')
    .split(/\s+/)
    .filter(Boolean);
};

test('production API and workflow pin only the approved D1', () => {
  assert.deepEqual(api.d1_databases, [
    {
      binding: 'DB',
      database_name: 'money-tracker',
      database_id: approved.d1,
      migrations_dir: '../../packages/db/migrations',
    },
  ]);
  assert.deepEqual(allowlist('PRODUCTION_API_D1_IDS'), [approved.d1]);
  assert.deepEqual(allowlist('PRODUCTION_API_D1_NAMES'), ['money-tracker']);
});

test('production site and workflow pin only the approved SESSION namespace', () => {
  assert.deepEqual(site.kv_namespaces, [{ binding: 'SESSION', id: approved.session }]);
  assert.deepEqual(allowlist('PRODUCTION_KV_IDS'), [approved.session]);
});

test('the site pins its own content database, media bucket and publishing cron', () => {
  assert.deepEqual(site.d1_databases, [
    { binding: 'DB', database_name: 'money-tracker-site', database_id: '8bcddc78-8a7c-4c6a-8592-7f79f0d7c0e6' },
  ]);
  assert.deepEqual(site.r2_buckets, [{ binding: 'MEDIA', bucket_name: 'money-tracker-site-media' }]);
  assert.deepEqual(site.triggers, { crons: ['* * * * *'] });
});

test('each workflow allows each Worker only its own database, and only the media bucket of its environment', () => {
  for (const [prefix, text, apiConfig, siteConfig] of [
    ['PRODUCTION', workflow, api, site],
    ['STAGING', stagingWorkflow, api.env.staging, site.env.staging],
  ]) {
    for (const [owner, { d1_databases }] of [
      ['API', apiConfig],
      ['SITE', siteConfig],
    ]) {
      assert.deepEqual(allowlist(`${prefix}_${owner}_D1_IDS`, text), [d1_databases[0].database_id]);
      assert.deepEqual(allowlist(`${prefix}_${owner}_D1_NAMES`, text), [d1_databases[0].database_name]);
    }
    assert.deepEqual(allowlist(`${prefix}_R2_BUCKETS`, text), [siteConfig.r2_buckets[0].bucket_name]);
    // A shared list would let either Worker point at the other's database.
    assert.doesNotMatch(text, new RegExp(`\\b${prefix}_D1_(IDS|NAMES)\\b`));
  }
});

test('production public origins, custom domains and internal API target agree', () => {
  assert.deepEqual(api.vars, { BASE_URL: approved.origin, TRUSTED_ORIGINS: approved.origin, DEMO_ENABLED: 'true' });
  assert.equal(api.name, 'money-tracker-api');
  assert.equal(web.name, 'money-tracker-web');
  assert.equal(site.name, 'money-tracker-site');
  assert.deepEqual(web.services, [{ binding: 'API', service: api.name }]);
  assert.deepEqual(web.routes, [{ pattern: 'app.money-tracker.online', custom_domain: true }]);
  assert.deepEqual(site.routes, [{ pattern: 'money-tracker.online', custom_domain: true }]);
  assert.deepEqual(allowlist('PRODUCTION_WORKERS'), [api.name, web.name, site.name]);
  assert.deepEqual(allowlist('PRODUCTION_ROUTE_HOSTS'), ['money-tracker.online', 'app.money-tracker.online']);
});

test('the API and web Workers answer on no workers.dev or preview host in production', () => {
  for (const config of [api, web]) {
    assert.equal(config.workers_dev, false);
    assert.equal(config.preview_urls, false);
  }
});

test('staging remains isolated with its existing names, resources, origins and routes', () => {
  assert.deepEqual(api.env.staging, {
    compatibility_flags: ['nodejs_compat', 'durable_object_io_tasks_prevent_eviction'],
    limits: { cpu_ms: 300000 },
    workers_dev: false,
    preview_urls: false,
    triggers: { crons: [] },
    vars: {
      BASE_URL: 'https://staging.money-tracker.online',
      TRUSTED_ORIGINS: 'https://staging.money-tracker.online',
      DEMO_ENABLED: 'true',
    },
    d1_databases: [
      {
        binding: 'DB',
        database_name: 'money-tracker-staging',
        database_id: '2571bef7-9069-4260-af38-431a361e1679',
        migrations_dir: '../../packages/db/migrations',
      },
    ],
    ratelimits: [{ name: 'DEMO_LIMITER', namespace_id: '1002', simple: { limit: 3, period: 60 } }],
    durable_objects: { bindings: [{ name: 'LEDGER', class_name: 'LedgerDO' }] },
    migrations: [{ tag: 'v1', new_sqlite_classes: ['LedgerDO'] }],
  });
  assert.deepEqual(web.env.staging, {
    workers_dev: false,
    preview_urls: false,
    routes: [{ pattern: 'staging.money-tracker.online', custom_domain: true }],
    services: [{ binding: 'API', service: 'money-tracker-api-staging' }],
  });
  assert.deepEqual(site.env.staging, {
    name: 'money-tracker-site-staging',
    routes: [{ pattern: 'site-staging.money-tracker.online', custom_domain: true }],
    kv_namespaces: [{ binding: 'SESSION', id: 'f5c974eb252e4dfaae4552503e079da0' }],
    d1_databases: [
      {
        binding: 'DB',
        database_name: 'money-tracker-site-staging',
        database_id: 'e14f9b50-8728-4f52-a7c0-0bcd9a01d26c',
      },
    ],
    r2_buckets: [{ binding: 'MEDIA', bucket_name: 'money-tracker-site-staging-media' }],
    triggers: { crons: ['* * * * *'] },
  });
  assert.notEqual(api.env.staging.d1_databases[0].database_id, approved.d1);
  assert.notEqual(site.env.staging.kv_namespaces[0].id, approved.session);
  assert.notEqual(site.env.staging.d1_databases[0].database_id, site.d1_databases[0].database_id);
});

test('package test databases stay local and production uses the top-level configs', () => {
  for (const name of ['db', 'auth', 'ledger']) {
    assert.equal(config(`packages/${name}/wrangler.jsonc`).d1_databases[0].database_id, 'local');
  }
  for (const app of [api, web, site]) assert.equal(app.env.production, undefined);
});
