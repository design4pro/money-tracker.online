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
  env?: Record<string, string | undefined>;
  repoRoot?: string;
}

/**
 * Picks the port a Playwright run serves on. In CI it is `E2E_PORT` or `ciPort`. Locally it refuses to
 * start without its own `E2E_PORT`, on one of the owner's dev ports, or from the main checkout (where `.git`
 * is a directory; in a worktree it is a file) unless `E2E_ALLOW_MAIN_CHECKOUT=1`.
 */
export function resolveE2EPort({ pkg, ciPort, env = process.env, repoRoot = REPO_ROOT }: E2EPortOptions): number {
  const raw = env.E2E_PORT?.trim();
  if (env.CI) return Number(raw || ciPort);

  const usage = `Run e2e on your own port from your own worktree: E2E_PORT=<port> pnpm -F ${pkg} e2e e2e/<name>.spec.ts`;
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
