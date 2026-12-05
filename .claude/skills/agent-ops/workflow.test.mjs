import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const workflow = readFileSync(new URL('../../../.github/workflows/deploy-production.yml', import.meta.url), 'utf8');
const code = workflow
  .split('      CHECK_DEPLOY_CONFIG: |\n')[1]
  .split('\n    steps:')[0]
  .split('\n')
  .map((l) => l.slice(8))
  .join('\n');

// Exercise the actual inline checker. Fake Wrangler supplies resolved fixtures; no provider, token or deploy.
// The tmp dir is resolved because the checker rejects a build path reached through a symbolic link, and the default
// macOS tmpdir (/var/folders/...) is one. `linkedBuild` links the build dir itself; `linkedRoot` passes every path
// through a link to the fixture root, so only an ancestor of the build dir is a link.
function check({
  config = {},
  raw = {},
  user = false,
  d1 = '',
  kv = '',
  linkedBuild = false,
  linkedRoot = false,
} = {}) {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'production-guard-')));
  const root = linkedRoot ? join(tmp, 'link') : tmp;
  if (linkedRoot) {
    mkdirSync(join(tmp, 'real'));
    symlinkSync(join(tmp, 'real'), root);
  }
  const app = join(root, 'app');
  const artifact = join(root, 'build');
  const cwd = join(root, 'empty');
  const module = join(root, 'wrangler/node_modules/wrangler');
  const realArtifact = linkedBuild ? join(root, 'build-real') : artifact;
  for (const dir of [app, realArtifact, cwd, module]) mkdirSync(dir, { recursive: true });
  if (linkedBuild) symlinkSync(realArtifact, artifact);
  const file = join(app, 'wrangler.jsonc');
  writeFileSync(file, '{}');
  writeFileSync(join(artifact, 'index.js'), '');
  const resolved = { name: 'money-tracker-api', main: join(artifact, 'index.js'), no_bundle: true, ...config };
  writeFileSync(
    join(module, 'index.js'),
    `
exports.experimental_readRawConfig = () => (${JSON.stringify({ rawConfig: raw, configPath: file, userConfigPath: file })});
exports.unstable_readConfig = ({ config }) => config === ${JSON.stringify(file)} ? ${JSON.stringify(resolved)} : {name:'name-only'};
`,
  );
  const result = spawnSync(process.execPath, ['-e', code], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      RUNNER_TEMP: root,
      APP_DIR: app,
      DEPLOY_CONFIG: file,
      ARTIFACT_DIR: artifact,
      DEPLOYS_USER_CONFIG: user ? 'true' : 'false',
      EXPECTED_WORKER: 'money-tracker-api',
      PRODUCTION_WORKERS: 'money-tracker-api money-tracker-web money-tracker-site',
      PRODUCTION_D1_NAMES: 'money-tracker',
      PRODUCTION_D1_IDS: d1,
      PRODUCTION_KV_IDS: kv,
      PRODUCTION_ROUTE_HOSTS: 'money-tracker.online app.money-tracker.online',
    },
  });
  rmSync(tmp, { recursive: true, force: true });
  return result;
}
test('production checker accepts reviewed target, rejects staging and unknown/bundle/foreign targets', () => {
  assert.equal(check().status, 0);
  for (const fixture of [
    { raw: { targetEnvironment: 'staging' } },
    { config: { name: 'money-tracker-api-staging' } },
    { config: { build: { command: 'untrusted' } } },
    { config: { unknown_binding: {} } },
    { config: { no_bundle: false } },
    { config: { services: [{ binding: 'API', service: 'foreign' }] } },
    { config: { routes: [{ pattern: 'foreign.example', custom_domain: true }] } },
    { config: { main: '/etc/passwd' } },
  ])
    assert.notEqual(check(fixture).status, 0, JSON.stringify(fixture));
});
test('production rejects local D1, localhost API and unpinned KV with actionable messages', () => {
  const local = check({
    config: { d1_databases: [{ binding: 'DB', database_name: 'money-tracker', database_id: 'local' }] },
  });
  assert.notEqual(local.status, 0);
  assert.match(local.stdout, /replace local.*PRODUCTION_D1_IDS/);
  const localhost = check({ user: true, config: { vars: { BASE_URL: 'http://localhost:8787' } } });
  assert.notEqual(localhost.status, 0);
  assert.match(localhost.stdout, /localhost is not deployable/);
  const unpinned = check({ config: { kv_namespaces: [{ binding: 'SESSION' }] } });
  assert.notEqual(unpinned.status, 0);
  assert.match(unpinned.stdout, /automatic provisioning is forbidden/);
  const valid = check({
    user: true,
    d1: 'reviewed-id',
    kv: 'reviewed-kv',
    config: {
      vars: { BASE_URL: 'https://app.money-tracker.online', TRUSTED_ORIGINS: 'https://app.money-tracker.online' },
      d1_databases: [{ binding: 'DB', database_name: 'money-tracker', database_id: 'reviewed-id' }],
      kv_namespaces: [{ binding: 'SESSION', id: 'reviewed-kv' }],
    },
  });
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
});
test('production rejects a build output reached through a symbolic link', () => {
  const linked = check({ linkedBuild: true });
  assert.notEqual(linked.status, 0);
  assert.match(linked.stdout, /build is reached through a symbolic link/);
});
test('production rejects a build output whose ancestor is a symbolic link', () => {
  const linked = check({ linkedRoot: true });
  assert.notEqual(linked.status, 0);
  assert.match(linked.stdout, /build is reached through a symbolic link/);
});
test('workflow keeps token isolation, main-only production, preflights and required push contexts', () => {
  const deploy = workflow.slice(workflow.indexOf('\n  deploy:'));
  assert.match(workflow, /branches: \[main\]/);
  assert.match(deploy, /name: production/);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.doesNotMatch(workflow.slice(0, workflow.indexOf('\n  deploy:')), /secrets\./);
  assert.ok(deploy.indexOf('Check site config') < deploy.indexOf('Apply D1 migrations'));
  assert.match(deploy, /WRANGLER_VERSION: 4\.170\.0/);
  const ci = readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const source = readFileSync(new URL('../../../.github/workflows/source-branch.yml', import.meta.url), 'utf8');
  assert.match(ci, /branches: \[main, develop\]/);
  assert.match(ci, /^  check:/m);
  assert.match(ci, /^  e2e:/m);
  assert.match(source, /branches: \[develop\]/);
  assert.match(source, /^  source-branch:/m);
  assert.match(source, /"\$HEAD_REF" != "develop"/);
});
