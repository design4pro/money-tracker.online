import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resolveE2EPort } from '../src/e2e-port';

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

  it('returns the own port from a worktree', () => {
    expect(resolveE2EPort({ ...web, env: { E2E_PORT: '5220' }, repoRoot: worktree })).toBe(5220);
  });

  it('refuses a missing, empty or malformed E2E_PORT and names the command', () => {
    for (const env of [{}, { E2E_PORT: '' }, { E2E_PORT: ' ' }, { E2E_PORT: 'abc' }, { E2E_PORT: '70000' }]) {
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

  it('names the site package for the site suite', () => {
    expect(() => resolveE2EPort({ pkg: '@mt/site', ciPort: 4321, env: {}, repoRoot: worktree })).toThrow(
      'E2E_PORT=<port> pnpm -F @mt/site e2e e2e/<name>.spec.ts',
    );
  });
});
