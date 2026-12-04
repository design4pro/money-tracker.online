import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { isCI, resolveE2EPort, reuseE2EServer } from '../node/e2e-port';

describe('resolveE2EPort', () => {
  let worktree: string;
  let mainCheckout: string;

  beforeEach(() => {
    worktree = mkdtempSync(join(tmpdir(), 'e2e-port-wt-'));
    writeFileSync(join(worktree, '.git'), 'gitdir: /elsewhere\n');
    mainCheckout = mkdtempSync(join(tmpdir(), 'e2e-port-main-'));
    mkdirSync(join(mainCheckout, '.git'));
  });

  afterEach(() => {
    rmSync(worktree, { recursive: true, force: true });
    rmSync(mainCheckout, { recursive: true, force: true });
  });

  const web = { pkg: '@mt/web', ciPort: 5173 } as const;
  const command = 'E2E_PORT=<port> pnpm -F @mt/web e2e e2e/<name>.spec.ts';

  it('keeps the CI default and override without any local checks', () => {
    expect(resolveE2EPort({ ...web, env: { CI: 'true' }, repoRoot: mainCheckout })).toBe(5173);
    expect(resolveE2EPort({ ...web, env: { CI: 'true', E2E_PORT: '5300' }, repoRoot: mainCheckout })).toBe(5300);
  });

  it('falls back to the CI port when E2E_PORT is empty in CI', () => {
    expect(resolveE2EPort({ ...web, env: { CI: '1', E2E_PORT: '' }, repoRoot: mainCheckout })).toBe(5173);
    expect(resolveE2EPort({ ...web, env: { CI: '1', E2E_PORT: ' ' }, repoRoot: mainCheckout })).toBe(5173);
  });

  it('treats an empty, 0 or false CI as a local run', () => {
    for (const CI of ['', '0', 'false', 'FALSE', 'False']) {
      expect(() => resolveE2EPort({ ...web, env: { CI }, repoRoot: worktree })).toThrow('E2E_PORT is not set.');
      expect(resolveE2EPort({ ...web, env: { CI, E2E_PORT: '5220' }, repoRoot: worktree })).toBe(5220);
    }
  });

  it('returns the own port from a worktree', () => {
    expect(resolveE2EPort({ ...web, env: { E2E_PORT: '5220' }, repoRoot: worktree })).toBe(5220);
  });

  it('refuses a missing, empty or malformed E2E_PORT and names the command', () => {
    for (const env of [
      {},
      { E2E_PORT: '' },
      { E2E_PORT: ' ' },
      { E2E_PORT: 'abc' },
      { E2E_PORT: '0' },
      { E2E_PORT: '70000' },
    ]) {
      expect(() => resolveE2EPort({ ...web, env, repoRoot: worktree })).toThrow(command);
    }
  });

  it("refuses the owner's dev ports", () => {
    for (const port of ['5173', '4321']) {
      expect(() => resolveE2EPort({ ...web, env: { E2E_PORT: port }, repoRoot: worktree })).toThrow(
        "is the owner's dev server port",
      );
    }
  });

  it('refuses the main checkout unless E2E_ALLOW_MAIN_CHECKOUT=1', () => {
    expect(() => resolveE2EPort({ ...web, env: { E2E_PORT: '5220' }, repoRoot: mainCheckout })).toThrow(
      'is the main checkout',
    );
    expect(
      resolveE2EPort({ ...web, env: { E2E_PORT: '5220', E2E_ALLOW_MAIN_CHECKOUT: '1' }, repoRoot: mainCheckout }),
    ).toBe(5220);
  });

  it('tells how to trust the port in the API', () => {
    expect(() => resolveE2EPort({ ...web, env: {}, repoRoot: worktree })).toThrow(
      'http://localhost:<port> must be in TRUSTED_ORIGINS in apps/api/.dev.vars',
    );
  });

  it('checks the repository it lives in when repoRoot is not given', () => {
    const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
    const isMainCheckout = statSync(join(repoRoot, '.git')).isDirectory();
    const resolve = () => resolveE2EPort({ ...web, env: { E2E_PORT: '5220' } });
    if (isMainCheckout) expect(resolve).toThrow(`${repoRoot} is the main checkout`);
    else expect(resolve()).toBe(5220);
  });

  it('names the site package for the site suite, which has no API to trust', () => {
    const site = () => resolveE2EPort({ pkg: '@mt/site', ciPort: 4321, env: {}, repoRoot: worktree });
    expect(site).toThrow('E2E_PORT=<port> pnpm -F @mt/site e2e e2e/<name>.spec.ts');
    expect(site).not.toThrow('TRUSTED_ORIGINS');
  });
});

describe('isCI', () => {
  it('is set for any value but empty, 0 or false', () => {
    for (const CI of ['1', 'true', 'TRUE', 'yes']) expect(isCI({ CI })).toBe(true);
    for (const CI of [undefined, '', ' ', '0', 'false', 'FALSE', 'False']) expect(isCI({ CI })).toBe(false);
  });
});

describe('reuseE2EServer', () => {
  it('refuses a busy port locally unless E2E_REUSE_SERVER=1', () => {
    expect(reuseE2EServer({})).toBe(false);
    expect(reuseE2EServer({ E2E_REUSE_SERVER: 'true' })).toBe(false);
    expect(reuseE2EServer({ E2E_REUSE_SERVER: '1' })).toBe(true);
    expect(reuseE2EServer({ CI: '0', E2E_REUSE_SERVER: '1' })).toBe(true);
  });

  it('never reuses a server in CI', () => {
    expect(reuseE2EServer({ CI: 'true' })).toBe(false);
    expect(reuseE2EServer({ CI: 'true', E2E_REUSE_SERVER: '1' })).toBe(false);
  });
});
