import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseArgs, playwrightArgs, specPattern } from './e2e-args.mjs';

test('a spec path becomes a regular expression that matches that one file', () => {
  assert.equal(specPattern('web', 'apps/web/e2e/auth.spec.ts'), '/e2e/auth\\.spec\\.ts$');
  assert.equal(specPattern('web', 'e2e/auth.spec.ts'), '/e2e/auth\\.spec\\.ts$');
  assert.equal(specPattern('web', './e2e/auth.spec.ts'), '/e2e/auth\\.spec\\.ts$');
  assert.equal(specPattern('site', '/Users/dev/wt/apps/site/e2e/home.spec.ts'), '/e2e/home\\.spec\\.ts$');
});

test('every character a regular expression reads specially is escaped in a file name', () => {
  assert.equal(
    specPattern('web', 'apps/web/e2e/a[1](b)+{c}|d^$?*.spec.ts'),
    '/e2e/a\\[1\\]\\(b\\)\\+\\{c\\}\\|d\\^\\$\\?\\*\\.spec\\.ts$',
  );
});

test('a trailing line and column stay after the anchor, where Playwright reads them', () => {
  assert.equal(specPattern('web', 'e2e/theme.spec.ts:45'), '/e2e/theme\\.spec\\.ts$:45');
  assert.equal(specPattern('web', 'apps/web/e2e/theme.spec.ts:45:7'), '/e2e/theme\\.spec\\.ts$:45:7');
  assert.equal(specPattern('web', 'e2e/a:1.spec.ts'), '/e2e/a:1\\.spec\\.ts$');
  assert.equal(specPattern('web', 'e2e/a.spec.ts:1:2:3'), '/e2e/a\\.spec\\.ts:1$:2:3');
});

test('arguments split into spec files and Playwright options', () => {
  assert.deepEqual(parseArgs(['e2e/a.spec.ts', '--workers=2', 'e2e/b.spec.ts']), {
    specs: ['e2e/a.spec.ts', 'e2e/b.spec.ts'],
    rest: ['--workers=2'],
  });
  assert.deepEqual(parseArgs(['e2e/a.spec.ts', '--', 'not-a-spec', '--grep=x']), {
    specs: ['e2e/a.spec.ts'],
    rest: ['not-a-spec', '--grep=x'],
  });
});

test('the web run is pnpm -F @mt/web e2e with the escaped specs and the options', () => {
  assert.deepEqual(playwrightArgs({ target: 'web', specs: ['apps/web/e2e/a.spec.ts'], rest: ['--workers=2'] }), [
    '-F',
    '@mt/web',
    'e2e',
    '/e2e/a\\.spec\\.ts$',
    '--workers=2',
  ]);
});

test('the site run uses the site package', () => {
  assert.deepEqual(playwrightArgs({ target: 'site', specs: [], rest: [] }), ['-F', '@mt/site', 'e2e']);
});

test('the burn-in repeats each spec five times without retries, and a later option overrides that', () => {
  const burnIn = ['--repeat-each=5', '--retries=0'];
  assert.deepEqual(playwrightArgs({ target: 'web', specs: ['e2e/a.spec.ts'], rest: [], burnIn: true }), [
    '-F',
    '@mt/web',
    'e2e',
    '/e2e/a\\.spec\\.ts$',
    ...burnIn,
  ]);
  assert.deepEqual(
    playwrightArgs({ target: 'web', specs: ['e2e/a.spec.ts'], rest: ['--repeat-each=2'], burnIn: true }).slice(-3),
    [...burnIn, '--repeat-each=2'],
  );
});

test('a burn-in without a spec is refused, since it would repeat the whole suite', () => {
  assert.throws(() => playwrightArgs({ target: 'web', specs: [], rest: [], burnIn: true }), /spec/);
});
