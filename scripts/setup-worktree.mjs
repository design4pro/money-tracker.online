// Prepares a fresh git worktree for development: `pnpm setup:worktree`. Safe to run again.
//   1. `pnpm install --frozen-lockfile`
//   2. apps/api/.dev.vars from apps/api/.dev.vars.example when it is missing (never read, never overwritten)
//   3. Playwright's Chromium, unless PLAYWRIGHT_CHROMIUM_PATH points at one
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, constants } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Copies the example next to `.dev.vars` when that file is missing; returns 'created' or 'kept'. */
export function copyDevVars(root) {
  const ignored = spawnSync('git', ['check-ignore', '-q', 'apps/api/.dev.vars'], { cwd: root });
  if (ignored.status !== 0) throw new Error('apps/api/.dev.vars is not git-ignored here; refusing to write it.');
  try {
    copyFileSync(join(root, 'apps/api/.dev.vars.example'), join(root, 'apps/api/.dev.vars'), constants.COPYFILE_EXCL);
    return 'created';
  } catch (error) {
    if (error.code === 'EEXIST') return 'kept';
    throw error;
  }
}

/** The commands to run, in order, before and after `.dev.vars`. */
export function setupSteps(env) {
  const steps = [['pnpm', 'install', '--frozen-lockfile']];
  if (!env.PLAYWRIGHT_CHROMIUM_PATH) steps.push(['pnpm', '-F', '@mt/web', 'exec', 'playwright', 'install', 'chromium']);
  return steps;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const [install, ...browser] = setupSteps(process.env);
  const run = ([command, ...args]) => execFileSync(command, args, { cwd: root, stdio: 'inherit' });
  run(install);
  console.log(`apps/api/.dev.vars: ${copyDevVars(root)}`);
  browser.forEach(run);
  console.log('Worktree ready: run the checks with `pnpm check`, e2e with `pnpm e2e:web <spec...>`.');
}
