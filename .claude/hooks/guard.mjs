#!/usr/bin/env node
// PreToolUse guard for Bash: blocks commands that only the user may run
// (production deploys and secrets, remote production D1, pushes to main, force pushes, PR merges).
// Exit code 2 blocks the call and shows the reason to the agent. Any error inside the hook also blocks.
import { execFileSync } from 'node:child_process';

const block = (reason) => {
  process.stderr.write(`Blocked by .claude/hooks/guard.mjs: ${reason}\n`);
  process.exit(2);
};

try {
  const input = JSON.parse(
    await new Promise((resolve, reject) => {
      let data = '';
      process.stdin.on('error', reject);
      process.stdin.on('data', (chunk) => (data += chunk));
      process.stdin.on('end', () => resolve(data || '{}'));
    }),
  );

  const command = input?.tool_input?.command ?? '';
  const cwd = input?.cwd || process.cwd();

  const segments = command
    .split(/&&|\|\||;|\||\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const isStaging = (s) => /(--env[ =]|-e )\s*staging\b/.test(s) || /CLOUDFLARE_ENV=staging\b/.test(s);

  // An unreadable branch counts as main, so the push is blocked.
  function currentBranch() {
    try {
      const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd,
        encoding: 'utf8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      return branch || 'main';
    } catch {
      return 'main';
    }
  }

  // Only segments that start with one of these tools (after env assignments) are checked,
  // so text such as a PR body or commit message that mentions a command is not blocked.
  const TOOL_START = /^[(\s]*(?:\w+=\S*\s+)*(git|gh|wrangler|npx|pnpm|npm|yarn|bunx|cf)\b/;

  function check(s) {
    const tool = s.match(TOOL_START)?.[1];
    if (!tool) return null;
    if (tool === 'git') return checkGit(s);
    if (tool === 'gh') return /^\S*\s*gh\s+pr\s+merge\b/.test(s.trim()) ? 'Merging PRs is for the user.' : null;
    return checkCloudflare(s);
  }

  function checkGit(s) {
    if (/\bgit\s+push\b/.test(s)) {
      if (/\s(--force|-f)(\s|$)/.test(s) || /\s\+\S+/.test(s))
        return 'Force pushes are blocked. Push a new commit instead.';
      const tokens = s.split(/\s+/);
      const at = tokens.indexOf('push');
      const args = tokens
        .slice(at + 1)
        .map((a) => a.replace(/['"]/g, ''))
        .filter((a) => a && !a.startsWith('-'));
      if (args.some((a) => /(^|:)(refs\/heads\/)?main$/.test(a)))
        return 'Pushing to main is blocked. Push the feature branch and open a PR.';
      // Pushes the current branch: no refspec, HEAD or @ (with or without :<dst>), or a refspec built at run time.
      const pushesCurrent = at < 0 || args.length < 2 || args.some((a) => /^(head|@)(:|$)/i.test(a) || /[$`]/.test(a));
      if (pushesCurrent && currentBranch() === 'main') return 'You are on main. Create a branch and push that instead.';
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
    const reason = check(s);
    if (reason) block(reason);
  }
  process.exit(0);
} catch (error) {
  const why = typeof error?.message === 'string' ? error.message : 'unknown error';
  block(`the guard failed (${why}), so the command is blocked. Check the hook input and command.`);
}
