// Runs Playwright for one app: `node scripts/e2e.mjs <web|site> [--burn-in] [spec files] [Playwright options]`, behind
// `pnpm e2e:web`, `pnpm e2e:site` and `pnpm e2e:web:burn-in`. Outside CI it first takes a free port for this worktree
// from the dev-port skill, which also lists the port in TRUSTED_ORIGINS of apps/api/.dev.vars, and passes it as
// E2E_PORT (an E2E_PORT already set is kept when free; E2E_ROLE picks the dev-port range, default `implementer`).
// E2E_DEV_PORT_SCRIPT points at another script with the same interface; the tests use it to stay off the real one.
// A Playwright option takes its value with `=` (`--workers=2`); a separate value would count as a spec file.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { isCI } from '../packages/shared/node/e2e-port.ts';
import { parseArgs, playwrightArgs } from './ci/e2e-args.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const [target, ...argv] = process.argv.slice(2);
const burnIn = argv.includes('--burn-in');
if (!['web', 'site'].includes(target)) {
  console.error('Usage: e2e.mjs <web|site> [--burn-in] [spec files] [Playwright options, values as --name=value]');
  process.exit(1);
}

const { specs, rest } = parseArgs(argv.filter((arg) => arg !== '--burn-in'));
let args;
try {
  args = playwrightArgs({ target, specs, rest, burnIn });
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const env = { ...process.env };
if (!isCI()) {
  const port = spawnSync(
    'node',
    [
      process.env.E2E_DEV_PORT_SCRIPT ?? '.claude/skills/dev-port/dev-port.mjs',
      process.env.E2E_ROLE ?? 'implementer',
      ...(process.env.E2E_PORT ? [process.env.E2E_PORT] : []),
    ],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  );
  if (port.status !== 0) process.exit(port.status ?? 1);
  env.E2E_PORT = port.stdout.trim();
}

const run = spawnSync('pnpm', args, { cwd: root, env, stdio: 'inherit' });
process.exit(run.status ?? 1);
