#!/usr/bin/env node
// PreToolUse guard for Bash: blocks commands that only the user may run
// (production deploys and secrets, remote production D1, pushes to main, force pushes, PR merges),
// and e2e runs that would reuse a dev server started from another checkout (it serves that checkout's code).
// Exit code 2 blocks the call and shows the reason to the agent.
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

const input = JSON.parse(
  await new Promise((resolve) => {
    let data = '';
    process.stdin.on('data', (chunk) => (data += chunk));
    process.stdin.on('end', () => resolve(data || '{}'));
  }),
);

const command = input?.tool_input?.command ?? '';
const startCwd = input?.cwd || process.cwd();

const segments = command
  .split(/&&|\|\||;|\||\n/)
  .map((s) => s.trim())
  .filter(Boolean);

// `E2E_PORT=<n>` anywhere in the command (inline or exported) sets the Playwright port; 5173 otherwise.
const e2ePort =
  command
    .match(/\bE2E_PORT=["']?(\d+)/g)
    ?.at(-1)
    ?.match(/\d+$/)[0] ?? '5173';

const isStaging = (s) => /(--env[ =]|-e )\s*staging\b/.test(s) || /CLOUDFLARE_ENV=staging\b/.test(s);

// Returns the trimmed output, '' when the command fails, and null when it times out.
const sh = (cmd, args, dir) => {
  try {
    return execFileSync(cmd, args, {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    }).trim();
  } catch (err) {
    return err.code === 'ETIMEDOUT' ? null : '';
  }
};
const toplevel = (dir) => sh('git', ['rev-parse', '--show-toplevel'], dir) ?? '';
// A folder whose branch cannot be read in time counts as main.
const onMain = (dir) => [null, 'main'].includes(sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'], dir));

// Follows `cd <dir>` only for one plain path that exists. Anything else (`$`, backticks, options, extra words,
// a missing folder) makes the folder unknown (null). Returns undefined when the segment is not a `cd`.
function cdTarget(s, dir) {
  const m = s.match(/^\(*\s*cd(?:\s+(.*))?$/);
  if (!m) return undefined;
  let arg = (m[1] ?? '').trim().replace(/^(["'])(.*)\1$/, '$2');
  if (!arg || arg.startsWith('-') || /[\s$`*?<>(){}|&;\\!"']/.test(arg)) return null;
  arg = arg.replace(/^~(?=\/|$)/, process.env.HOME ?? '~');
  if (!dir && !isAbsolute(arg)) return null;
  const target = resolve(dir ?? '/', arg);
  return statSync(target, { throwIfNoEntry: false })?.isDirectory() ? target : null;
}

// Only segments that start with one of these tools (after env assignments) are checked,
// so text such as a PR body or commit message that mentions a command is not blocked.
const TOOL_START = /^[(\s]*(?:\w+=\S*\s+)*(git|gh|wrangler|npx|pnpm|npm|yarn|bunx|cf)\b/;

// A real e2e run: the `e2e` script after pnpm/npm/yarn and their folder options, or `playwright test`.
// Paths that contain "e2e" (`prettier apps/web/e2e`, `tsc -p e2e`) are not runs.
const E2E_RUN =
  /\b(?:pnpm|npm|yarn)\s+(?:(?:-F|--filter|-C|--dir|--prefix|-w|--workspace)(?:=|\s+)\S+\s+|run\s+)*e2e(?::[\w-]+)?(?=\s|\)|$)|\bplaywright\s+test\b/;

function check(s, dirs) {
  const tool = s.match(TOOL_START)?.[1];
  if (!tool) return null;
  if (tool === 'git') return checkGit(s, dirs);
  if (tool === 'gh') return /^\S*\s*gh\s+pr\s+merge\b/.test(s.trim()) ? 'Merging PRs is for the user.' : null;
  return checkCloudflare(s);
}

// `dirs`: the starting folder plus every folder the command has `cd`-ed into so far.
function checkGit(s, dirs) {
  s = s.replace(/\)+$/, ''); // the end of a `(cd x && git push)` subshell
  if (/\bgit\s+push\b/.test(s)) {
    if (/\s(--force|-f)(\s|$)/.test(s) || /\s\+\S+/.test(s))
      return 'Force pushes are blocked. Push a new commit instead.';
    const args = s
      .split(/\s+/)
      .slice(s.split(/\s+/).indexOf('push') + 1)
      .filter((a) => !a.startsWith('-'));
    if (args.some((a) => /(^|:)(refs\/heads\/)?main$/.test(a)))
      return 'Pushing to main is blocked. Push the feature branch and open a PR.';
    if (args.length < 2 && [...dirs].some(onMain)) return 'You are on main. Create a branch and push that instead.';
  }
  return null;
}

function checkCloudflare(s) {
  if (/\bwrangler\b/.test(s)) {
    if (/\b(deploy|versions\s+deploy|rollback)\b/.test(s) && !isStaging(s))
      return 'Production deploys are blocked. Use --env staging (or the deploy:staging script); the user runs production.';
    if (/\bsecret(s)?\b/.test(s) && /\b(put|delete|bulk)\b/.test(s) && !isStaging(s))
      return 'Production secrets are for the user. Use --env staging.';
    if (/\bd1\b/.test(s) && /--remote\b/.test(s) && !isStaging(s))
      return 'Remote production D1 is blocked. Use --env staging, or --local.';
  }
  if (/\b(pnpm|npm|yarn)\b/.test(s) && /(^|\s)(run\s+)?deploy(\s|$)/.test(s) && !isStaging(s))
    return 'The production deploy script is blocked. Use deploy:staging; the user runs production.';
  return null;
}

// Playwright's `reuseExistingServer` tests whatever already listens on the port. Block the run when that server
// was started from another checkout; a server from this checkout, or a free port, is fine.
function checkE2e(s, cwd) {
  const dir = s.match(/\s(?:-C|--dir)[ =]["']?([^\s"']+)/)?.[1];
  if (!cwd && !(dir && isAbsolute(dir))) return null;
  const mine = toplevel(dir ? resolve(cwd ?? '/', dir) : cwd);
  if (!mine) return null;
  for (const pid of (sh('lsof', ['-nP', `-iTCP:${e2ePort}`, '-sTCP:LISTEN', '-t']) ?? '').split('\n').filter(Boolean)) {
    const serverDir = sh('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn'])?.match(/^n(.+)$/m)?.[1];
    const theirs = serverDir && toplevel(serverDir);
    if (theirs && theirs !== mine)
      return `Port ${e2ePort} is held by a dev server from ${theirs}, so e2e would test that checkout's code. Get a free port with \`node .claude/skills/dev-port/dev-port.mjs <role>\` and run with E2E_PORT=<port>.`;
  }
  return null;
}

const block = (reason) => {
  process.stderr.write(`Blocked by .claude/hooks/guard.mjs: ${reason}\n`);
  process.exit(2);
};

// The safety rules run on every segment first; the slower e2e port check runs only after all of them pass.
let cwd = startCwd;
const dirs = new Set([startCwd]);
const e2eRuns = [];
for (const s of segments) {
  const cd = cdTarget(s, cwd);
  if (cd !== undefined) {
    cwd = cd;
    if (cd) dirs.add(cd);
  }
  const reason = check(s, dirs);
  if (reason) block(reason);
  if (TOOL_START.test(s) && E2E_RUN.test(s)) e2eRuns.push([s, cwd]);
}
for (const [s, dir] of e2eRuns) {
  const reason = checkE2e(s, dir);
  if (reason) block(reason);
}
process.exit(0);
