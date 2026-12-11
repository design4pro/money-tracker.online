import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Runs the real oxlint CLI with the real root config on fixtures in a temp dir that mirrors the repo layout (config
// globs apply only under the config's directory, and oxlint rejects paths with `..`).

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const oxlintBin = join(repoRoot, 'node_modules/.bin/oxlint');

// A load in an effect with no cleanup; `useState` and friends are left undeclared, as no rule here asks for them.
const unguardedLoad =
  'export const C = () => {\n  const [x, setX] = useState(0);\n  useEffect(() => {\n    load().then(setX);\n  }, []);\n  return x;\n};\n';

type Result = { status: number | null; byFile: Map<string, string[]> };

const dirs: string[] = [];

function lint(fixtures: Record<string, string>): Result {
  const dir = mkdtempSync(join(tmpdir(), 'mt-oxlint-'));
  dirs.push(dir);
  symlinkSync(join(repoRoot, 'oxlint.config.mts'), join(dir, 'oxlint.config.mts'));
  symlinkSync(join(repoRoot, 'node_modules'), join(dir, 'node_modules'));
  mkdirSync(join(dir, 'tools'));
  symlinkSync(join(repoRoot, 'tools/oxlint'), join(dir, 'tools/oxlint'));
  for (const [path, code] of Object.entries(fixtures)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), code);
  }
  const run = spawnSync(oxlintBin, ['--disable-nested-config', '--format=json', ...Object.keys(fixtures)], {
    cwd: dir,
    encoding: 'utf8',
  });
  const report = JSON.parse(run.stdout) as { diagnostics: { code: string; filename: string }[] };
  const byFile = new Map<string, string[]>();
  for (const { code, filename } of report.diagnostics) {
    byFile.set(filename, [...(byFile.get(filename) ?? []), code]);
  }
  return { status: run.status, byFile };
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('root config, fixtures that must fire', () => {
  let result: Result;
  beforeAll(() => {
    result = lint({
      'apps/api/test/other.test.ts': "import { SELF } from 'cloudflare:test';\nexport const s = SELF;\n",
      'apps/web/src/lib/a.ts': "import Big from 'big.js';\nexport const n = Number(new Big('1').toFixed(2));\n",
      'apps/web/src/lib/b.ts': "export const f = (e: Error) => e.message.includes('rate');\n",
      'packages/x/src/c.ts': "import { x } from '../../../legacy/moneymatter/x';\nexport { x };\n",
      'apps/api/test/health.test.ts': "import { x } from '../../../legacy/moneymatter/x';\nexport { x };\n",
      'apps/api/test/sub/health.test.ts': "import { SELF } from 'cloudflare:test';\nexport const s = SELF;\n",
      'apps/api/test/helpers.ts': "import { SELF as s } from 'cloudflare:test';\nexport { s };\n",
      'apps/web/src/lib/k.ts': 'export const f = (router: { invalidate: () => void }) => router.invalidate();\n',
      'apps/web/src/lib/o.tsx': unguardedLoad,
      'apps/api/test/alarm.test.ts':
        'export const f = async (runDurableObjectAlarm: () => Promise<boolean>) => {\n  await runDurableObjectAlarm();\n};\n',
    });
  }, 30_000);

  it('exits non-zero', () => {
    expect(result.status).toBe(1);
  });
  it('bans SELF outside the unauthenticated test files and names the helper', () => {
    expect(result.byFile.get('apps/api/test/other.test.ts')).toEqual(['eslint(no-restricted-imports)']);
  });
  it('bans float conversion in a file that imports big.js', () => {
    expect(result.byFile.get('apps/web/src/lib/a.ts')).toEqual(['mt(money-no-float)']);
  });
  it('bans error text parsing in apps/web/src', () => {
    expect(result.byFile.get('apps/web/src/lib/b.ts')).toEqual(['mt(no-error-text-parsing)']);
  });
  it('asks for `sync` on router.invalidate() in apps/web/src', () => {
    expect(result.byFile.get('apps/web/src/lib/k.ts')).toEqual(['mt(router-invalidate-sync)']);
  });
  it('asks for a cleanup on a load in an effect in apps/web/src', () => {
    expect(result.byFile.get('apps/web/src/lib/o.tsx')).toEqual(['mt(effect-load-cleanup)']);
  });
  it('asks to check what runDurableObjectAlarm answered in apps/api/test', () => {
    expect(result.byFile.get('apps/api/test/alarm.test.ts')).toEqual(['mt(do-alarm-run-checked)']);
  });
  it('bans importing legacy/ from packages/', () => {
    expect(result.byFile.get('packages/x/src/c.ts')).toEqual(['eslint(no-restricted-imports)']);
  });
  it('keeps the legacy ban in the files that may use SELF', () => {
    expect(result.byFile.get('apps/api/test/health.test.ts')).toEqual(['eslint(no-restricted-imports)']);
  });
  it('allows SELF only in the two named files, not a same-named file in a subfolder', () => {
    expect(result.byFile.get('apps/api/test/sub/health.test.ts')).toEqual(['eslint(no-restricted-imports)']);
  });
  it('bans SELF under an import alias', () => {
    expect(result.byFile.get('apps/api/test/helpers.ts')).toEqual(['eslint(no-restricted-imports)']);
  });
});

describe('root config, fixtures that must stay clean', () => {
  let result: Result;
  beforeAll(() => {
    result = lint({
      'apps/api/test/health.test.ts': "import { SELF } from 'cloudflare:test';\nexport const s = SELF;\n",
      'apps/api/test/api.test.ts': "import { SELF } from 'cloudflare:test';\nexport const s = SELF;\n",
      'apps/api/test/d.test.ts': "import { env } from 'cloudflare:test';\nexport const e = env;\n",
      'apps/web/test/e.test.ts': "import Big from 'big.js';\nexport const n = Number(new Big('1').toFixed(2));\n",
      'apps/api/src/f.ts': "export const f = (e: Error) => e.message.includes('rate');\n",
      'apps/web/src/lib/g.ts':
        "export const f = (e: Error) =>\n  // oxlint-disable-next-line mt/no-error-text-parsing -- parses a browser error, no API code\n  e.message.includes('x');\n",
      'apps/web/src/lib/h.ts': 'export {};\n',
      'apps/web/src/lib/i.test.ts': "export const f = (e: Error) => e.message.includes('rate');\n",
      'apps/web/src/lib/j.spec.ts': "export const f = (e: Error) => e.message.includes('rate');\n",
      'apps/web/src/lib/l.test.ts': 'export const f = (router: { invalidate: () => void }) => router.invalidate();\n',
      'apps/web/test/m.ts': 'export const f = (router: { invalidate: () => void }) => router.invalidate();\n',
      'apps/web/test/o.tsx': unguardedLoad,
      'apps/web/test/n.test.ts':
        'export const f = async (runDurableObjectAlarm: () => Promise<boolean>) => {\n  await runDurableObjectAlarm();\n};\n',
    });
  }, 30_000);

  it('exits zero with no diagnostics', () => {
    expect([...result.byFile.entries()]).toEqual([]);
    expect(result.status).toBe(0);
  });
});

describe('root config, ignored paths', () => {
  const bad =
    "import Big from 'big.js';\nexport const n = Number(new Big('1'));\nexport const f = (e: Error) => e.message.includes('x');\nexport const u = (a: number) => {\n  const unused = 1;\n  return a;\n};\n";
  let result: Result;
  beforeAll(() => {
    result = lint({
      'legacy/moneymatter/packages/x/src/a.ts': bad,
      'apps/web/.astro/types.ts': bad,
      'apps/web/src/routeTree.gen.ts': bad,
      'apps/web/dist/a.ts': bad,
      'apps/web/src/lib/ok.ts': 'export {};\n',
    });
  }, 30_000);

  it('skips legacy/, .astro, routeTree.gen.ts and dist, and reports nothing for them', () => {
    expect([...result.byFile.entries()]).toEqual([]);
    expect(result.status).toBe(0);
  });
});

describe('root config, the same code outside the ignored paths', () => {
  const bad = "import Big from 'big.js';\nexport const n = Number(new Big('1'));\n";
  let result: Result;
  beforeAll(() => {
    result = lint({
      'apps/web/src/routeTree.ts': bad,
      'apps/web/src/lib/astro.ts': bad,
    });
  }, 30_000);

  it('still lints a near-miss file name, so the ignores are not too wide', () => {
    expect(result.byFile.get('apps/web/src/routeTree.ts')).toEqual(['mt(money-no-float)']);
    expect(result.byFile.get('apps/web/src/lib/astro.ts')).toEqual(['mt(money-no-float)']);
  });
});
