#!/usr/bin/env node
// PreToolUse guard for Bash: blocks commands that only the user may run
// (production deploys and secrets, remote production D1, pushes to main, force pushes, PR merges),
// and e2e runs that would reuse a dev server started from another checkout (it serves that checkout's code).
// Exit code 2 blocks the call and shows the reason to the agent.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const input = JSON.parse(
  await new Promise((resolve) => {
    let data = '';
    process.stdin.on('data', (chunk) => (data += chunk));
    process.stdin.on('end', () => resolve(data || '{}'));
  }),
);

const command = input?.tool_input?.command ?? '';
let cwd = input?.cwd || process.cwd();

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

const sh = (cmd, args, dir = cwd) => {
  try {
    return execFileSync(cmd, args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};
const currentBranch = () => sh('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
const toplevel = (dir) => sh('git', ['rev-parse', '--show-toplevel'], dir);

// Only segments that start with one of these tools (after env assignments) are checked,
// so text such as a PR body or commit message that mentions a command is not blocked.
const TOOL_START = /^[(\s]*(?:\w+=\S*\s+)*(git|gh|wrangler|npx|pnpm|npm|yarn|bunx|cf)\b/;

function check(s) {
  const tool = s.match(TOOL_START)?.[1];
  if (!tool) return null;
  if (tool === 'git') return checkGit(s);
  if (tool === 'gh') return /^\S*\s*gh\s+pr\s+merge\b/.test(s.trim()) ? 'Merging PRs is for the user.' : null;
  return checkCloudflare(s) ?? checkE2e(s);
}

// Playwright's `reuseExistingServer` tests whatever already listens on the port. Block the run when that server
// was started from another checkout; a server from this checkout, or a free port, is fine.
function checkE2e(s) {
  if (!/(\be2e\b|\bplaywright\s+test\b)/.test(s)) return null;
  const dir = s.match(/\s(?:-C|--dir)[ =]["']?([^\s"']+)/)?.[1];
  const mine = toplevel(dir ? resolve(cwd, dir) : cwd);
  if (!mine) return null;
  for (const pid of sh('lsof', ['-nP', `-iTCP:${e2ePort}`, '-sTCP:LISTEN', '-t'])
    .split('\n')
    .filter(Boolean)) {
    const serverDir = sh('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn']).match(/^n(.+)$/m)?.[1];
    const theirs = serverDir && toplevel(serverDir);
    if (theirs && theirs !== mine)
      return `Port ${e2ePort} is held by a dev server from ${theirs}, so e2e would test that checkout's code. Get a free port with \`node .claude/skills/dev-port/dev-port.mjs <role>\` and run with E2E_PORT=<port>.`;
  }
  return null;
}

function checkGit(s) {
  if (/\bgit\s+push\b/.test(s)) {
    if (/\s(--force|-f)(\s|$)/.test(s) || /\s\+\S+/.test(s))
      return 'Force pushes are blocked. Push a new commit instead.';
    const args = s
      .split(/\s+/)
      .slice(s.split(/\s+/).indexOf('push') + 1)
      .filter((a) => !a.startsWith('-'));
    if (args.some((a) => /(^|:)(refs\/heads\/)?main$/.test(a)))
      return 'Pushing to main is blocked. Push the feature branch and open a PR.';
    if (args.length < 2 && currentBranch() === 'main') return 'You are on main. Create a branch and push that instead.';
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

for (const s of segments) {
  const cd = s.match(/^cd\s+["']?([^"']+?)["']?$/)?.[1];
  if (cd) cwd = resolve(cwd, cd.replace(/^~(?=\/|$)/, process.env.HOME ?? '~'));
  const reason = check(s);
  if (reason) {
    process.stderr.write(`Blocked by .claude/hooks/guard.mjs: ${reason}\n`);
    process.exit(2);
  }
}
process.exit(0);
