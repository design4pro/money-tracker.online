#!/usr/bin/env node
// Sets up (or tears down) a review environment: a detached worktree of a ref with its own dev server and,
// optionally, a seeded throwaway user. Run from any checkout of this repo; `--seed` runs the worktree's own
// seed.mts, so the data matches the ref under review.
//
//   node .claude/skills/review-env/review-env.mjs up <ref> <role> [--path <dir>] [--port <n>] [--seed] [--extreme]
// `--port` is a preference: when something already listens there, dev-port picks a free port instead.
//   node .claude/skills/review-env/review-env.mjs down <path> [--keep-worktree]
//
// `up` writes an owner marker (<path>/.design-review/env/owner.json) into every worktree it creates. Run again on a
// path it created for the same role, it moves the worktree to the ref and restarts its server, so a follow-up round
// reuses the install. It refuses any other existing path, and `down` refuses a path without the marker, so an agent
// never runs in, stops or removes a worktree another agent made by hand.
// Logs and the server record go to <path>/.design-review/env/ (git-ignored). `.dev.vars` is never printed.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { worktreePath, assertWorktreePath } from './worktree-path.mjs';

const SKILLS = dirname(dirname(fileURLToPath(import.meta.url)));
/** Every agent port (see dev-port), so any role's server is a trusted origin. */
const AGENT_PORTS = Array.from({ length: 50 }, (_, i) => 5180 + i);

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    path: { type: 'string' },
    port: { type: 'string' },
    seed: { type: 'boolean', default: false },
    extreme: { type: 'boolean', default: false },
    'keep-worktree': { type: 'boolean', default: false },
  },
});
const [command, ...args] = positionals;

const run = (cmd, argv, cwd) =>
  execFileSync(cmd, argv, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const git = (cwd, ...argv) => run('git', argv, cwd);

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** Runs a command with its output in a log file; on failure prints the log's last lines and exits. */
function logged(cmd, argv, cwd, log) {
  const fd = openSync(log, 'w');
  try {
    execFileSync(cmd, argv, { cwd, stdio: ['ignore', fd, fd] });
  } catch {
    fail(`${cmd} ${argv.join(' ')} failed in ${cwd}. Last lines of ${log}:\n${tail(log)}`);
  }
}

function tail(file) {
  return readFileSync(file, 'utf8').trimEnd().split('\n').slice(-30).join('\n');
}

/** The marker `up` writes into a worktree it creates; its absence means another agent made the path. */
const ownerFile = (path) => join(path, '.design-review/env/owner.json');

function readOwner(path) {
  try {
    const owner = JSON.parse(readFileSync(ownerFile(path), 'utf8'));
    return owner.createdBy === 'review-env' ? owner : null;
  } catch {
    return null;
  }
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Stops the dev server `up` started in this worktree (its whole process group: pnpm, vite, workerd). */
async function stopServer(path) {
  const record = join(path, '.design-review/env/server.json');
  if (!existsSync(record)) return;
  const { pid } = JSON.parse(readFileSync(record, 'utf8'));
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    if (!alive(pid)) break;
    try {
      process.kill(-pid, signal);
    } catch {}
    for (let i = 0; i < 20 && alive(pid); i++) await new Promise((r) => setTimeout(r, 250));
  }
  writeFileSync(record, JSON.stringify({ pid, stopped: true }));
}

/** Copies the main checkout's `.dev.vars` (or the example) and lists every agent port in TRUSTED_ORIGINS. */
function writeDevVars(main, path) {
  try {
    git(path, 'check-ignore', '-q', 'apps/api/.dev.vars');
  } catch {
    fail('apps/api/.dev.vars is not git-ignored in the worktree; refusing to write it.');
  }
  const source = existsSync(join(main, 'apps/api/.dev.vars'))
    ? join(main, 'apps/api/.dev.vars')
    : join(path, 'apps/api/.dev.vars.example');
  const lines = readFileSync(source, 'utf8').split('\n');
  const i = lines.findIndex((l) => /^\s*TRUSTED_ORIGINS\s*=/.test(l));
  const current =
    i === -1
      ? ''
      : lines[i]
          .slice(lines[i].indexOf('=') + 1)
          .trim()
          .replace(/^["']|["']$/g, '');
  const origins = new Set(
    current
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  );
  for (const port of AGENT_PORTS) origins.add(`http://localhost:${port}`);
  const entry = `TRUSTED_ORIGINS=${[...origins].join(',')}`;
  if (i === -1) lines.push(entry);
  else lines[i] = entry;
  writeFileSync(join(path, 'apps/api/.dev.vars'), lines.join('\n'));
  return source.endsWith('.example') ? 'from .dev.vars.example' : 'from the main checkout';
}

async function up(ref, role) {
  if (!ref || !role) fail('Usage: review-env.mjs up <ref> <role> [--path <dir>] [--port <n>] [--seed] [--extreme]');
  const here = process.cwd();
  const main = dirname(git(here, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  try {
    git(here, 'fetch', 'origin', '--quiet');
  } catch {
    console.error('git fetch origin failed; using local refs.');
  }
  let sha;
  try {
    sha = git(here, 'rev-parse', '--verify', `${ref}^{commit}`);
  } catch {
    fail(`Unknown ref ${ref}. Use a branch (origin/<branch>), tag or commit.`);
  }
  const tag = ref
    .replace(/^origin\//, '')
    .replace(/[^\w.-]+/g, '-')
    .slice(0, 40);
  // The default path is unique per run, so two reviewers of the same branch never share one.
  const path = opts.path
    ? assertWorktreePath(main, resolve(opts.path))
    : worktreePath(main, `${tag}-${role}-${randomBytes(3).toString('hex')}`);
  const env = join(path, '.design-review/env');

  if (existsSync(path)) {
    const owner = readOwner(path);
    if (!owner) fail(`${path} exists and review-env did not create it; it may be another agent's. Pick a new --path.`);
    if (owner.role !== role)
      fail(`${path} belongs to a ${owner.role} review; pick a new --path for your own ${role} worktree.`);
    await stopServer(path);
    git(path, 'checkout', '--quiet', '--detach', sha);
  } else {
    mkdirSync(dirname(path), { recursive: true });
    git(here, 'worktree', 'add', '--quiet', '--detach', path, sha);
    mkdirSync(env, { recursive: true });
    writeFileSync(
      ownerFile(path),
      JSON.stringify({ createdBy: 'review-env', role, created: new Date().toISOString() }),
    );
  }

  const vars = writeDevVars(main, path);
  logged('pnpm', ['install', '--frozen-lockfile'], path, join(env, 'install.log'));
  logged('pnpm', ['-F', '@mt/web', 'db:migrate'], path, join(env, 'migrate.log'));

  const devPort = [join(SKILLS, 'dev-port/dev-port.mjs'), role, ...(opts.port ? [opts.port] : [])];
  const port = run('node', devPort, path);
  const url = `http://localhost:${port}`;
  const log = join(env, 'server.log');
  const out = openSync(log, 'w');
  const server = spawn('pnpm', ['exec', 'vite', 'dev', '--port', port, '--strictPort'], {
    cwd: join(path, 'apps/web'),
    detached: true,
    stdio: ['ignore', out, out],
  });
  server.unref();
  writeFileSync(join(env, 'server.json'), JSON.stringify({ pid: server.pid, port: Number(port), url, sha }));

  const deadline = Date.now() + 180_000;
  for (;;) {
    if (!alive(server.pid)) fail(`The dev server exited. Last lines of ${log}:\n${tail(log)}`);
    try {
      if ((await fetch(`${url}/login`)).ok) break;
    } catch {}
    if (Date.now() > deadline) fail(`The dev server did not answer on ${url} within 3 minutes. See ${log}.`);
    await new Promise((r) => setTimeout(r, 1000));
  }

  console.log(`WORKTREE: ${path} (${ref} at ${sha.slice(0, 9)})`);
  console.log(`URL: ${url}`);
  console.log(`DEV_VARS: apps/api/.dev.vars ${vars}, ports 5180-5229 trusted`);
  console.log(`LOGS: ${env}/`);
  console.log(`STOP: node ${join(SKILLS, 'review-env/review-env.mjs')} down ${path}`);

  if (opts.seed) {
    const seedScript = join(path, '.claude/skills/review-env/seed.mts');
    if (!existsSync(seedScript)) fail(`${ref} has no .claude/skills/review-env/seed.mts; the server is still running.`);
    const seedArgs = [seedScript, url, '--out', join(path, '.design-review/seed')];
    if (opts.extreme) seedArgs.push('--extreme');
    try {
      execFileSync('node', seedArgs, { stdio: 'inherit' });
    } catch {
      fail('Seeding failed; the server is still running.');
    }
  }
}

async function down(target) {
  if (!target) fail('Usage: review-env.mjs down <path> [--keep-worktree]');
  if (!existsSync(target)) fail(`${target} does not exist.`);
  const path = realpathSync(target);
  if (!readOwner(path))
    fail(`${path} has no review-env owner marker; review-env did not create it, so it leaves it alone.`);
  await stopServer(path);
  if (opts['keep-worktree']) return console.log(`Stopped the server in ${path}.`);
  const main = realpathSync(dirname(git(path, 'rev-parse', '--path-format=absolute', '--git-common-dir')));
  const worktrees = git(path, 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter((l) => l.startsWith('worktree '))
    .map((l) => l.slice('worktree '.length))
    .map((p) => (existsSync(p) ? realpathSync(p) : p));
  if (path === main || !worktrees.includes(path)) fail(`${path} is not a linked worktree; not removing it.`);
  git(main, 'worktree', 'remove', '--force', path);
  console.log(`Stopped the server and removed ${path}.`);
}

if (command === 'up') await up(...args);
else if (command === 'down') await down(...args);
else fail('Usage: review-env.mjs up <ref> <role> [options] | down <path> [--keep-worktree]');
