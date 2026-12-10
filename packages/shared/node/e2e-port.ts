import { statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Dev ports the owner's own servers use: `vite dev` for @mt/web and `astro dev` for @mt/site. */
export const RESERVED_DEV_PORTS: readonly number[] = [5173, 4321];

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

export interface E2EPortOptions {
  /** Workspace package whose e2e suite is starting, named in the error. */
  pkg: '@mt/web' | '@mt/site';
  /** Port used in CI when `E2E_PORT` is unset. */
  ciPort: number;
  env?: Env;
  repoRoot?: string;
}

type Env = Record<string, string | undefined>;

/** `CI` counts as set unless it is empty, `0` or `false` (any case). */
export function isCI(env: Env = process.env): boolean {
  const v = env.CI?.trim().toLowerCase();
  return !!v && v !== '0' && v !== 'false';
}

/**
 * Whether Playwright may run against a server already listening on the e2e port instead of starting its own. Only a
 * local run with `E2E_REUSE_SERVER=1` may, for a server the caller started itself (such as `review-env up`); any
 * other server on the port could be another worktree's branch, so by default Playwright fails on a busy port.
 */
export function reuseE2EServer(env: Env = process.env): boolean {
  return !isCI(env) && env.E2E_REUSE_SERVER === '1';
}

/**
 * Picks the port a Playwright run serves on. In CI (see `isCI`) it is `E2E_PORT` or `ciPort`. Locally it refuses to
 * start without its own `E2E_PORT`, on one of the owner's dev ports, or from the main checkout (where `.git`
 * is a directory; in a worktree it is a file) unless `E2E_ALLOW_MAIN_CHECKOUT=1`.
 */
export function resolveE2EPort({ pkg, ciPort, env = process.env, repoRoot = REPO_ROOT }: E2EPortOptions): number {
  const raw = env.E2E_PORT?.trim();
  if (isCI(env)) return Number(raw || ciPort);

  const script = pkg === '@mt/web' ? 'pnpm e2e:web' : 'pnpm e2e:site';
  const usage = [
    `Run e2e from your own worktree with \`${script} e2e/<name>.spec.ts\`, which picks a free port itself; to choose one: E2E_PORT=<port> ${script} e2e/<name>.spec.ts`,
    ...(pkg === '@mt/web'
      ? [
          'http://localhost:<port> must be in TRUSTED_ORIGINS in apps/api/.dev.vars, or Better Auth answers "Invalid origin";',
          '`pnpm -s dev:port <role>` picks a free port and adds it there.',
        ]
      : []),
  ].join('\n');
  const refuse = (reason: string) => new Error(`${reason}\n${usage}`);

  if (!raw) throw refuse('E2E_PORT is not set.');
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || port < 1 || port > 65535) throw refuse(`E2E_PORT=${raw} is not a valid port.`);
  if (RESERVED_DEV_PORTS.includes(port)) throw refuse(`E2E_PORT=${port} is the owner's dev server port.`);
  if (env.E2E_ALLOW_MAIN_CHECKOUT !== '1' && isDirectory(join(repoRoot, '.git'))) {
    throw refuse(`${repoRoot} is the main checkout (set E2E_ALLOW_MAIN_CHECKOUT=1 to run here anyway).`);
  }
  return port;
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
