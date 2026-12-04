#!/usr/bin/env node
// PreToolUse guard for Bash: blocks commands that only the user may run
// (production deploys and secrets, remote production D1, pushes to main, force pushes, PR merges).
// Exit code 2 blocks the call and shows the reason to the agent. Any error inside the hook also blocks.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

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

  // Splits on && || ; | newline and a bare & (not the & of 2>&1 or &>), and drops a leading ( { ! and a trailing ) &.
  const split = (text) =>
    text
      .split(/&&|\|\||;|\||(?<![<>])&(?!>)|\n/)
      .map((s) =>
        s
          .trim()
          .replace(/^[\s({!]+/, '')
          .replace(/[\s)&]+$/, ''),
      )
      .filter(Boolean);

  // Shell words with quotes and backslash escapes removed. An unclosed quote runs to the end.
  function words(s) {
    const out = [];
    let word = null;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (/\s/.test(c)) {
        if (word !== null) out.push(word);
        word = null;
        continue;
      }
      word ??= '';
      if (c === '\\') word += s[++i] ?? '';
      else if (c === '$' && s[i + 1] === "'") continue;
      else if (c === "'") {
        const end = s.indexOf("'", i + 1) < 0 ? s.length : s.indexOf("'", i + 1);
        word += s.slice(i + 1, end);
        i = end;
      } else if (c === '"') {
        let j = i + 1;
        for (; j < s.length && s[j] !== '"'; j++) {
          if (s[j] === '\\' && '"\\$`'.includes(s[j + 1] ?? 'x')) j++;
          word += s[j];
        }
        i = j;
      } else word += c;
    }
    if (word !== null) out.push(word);
    return out;
  }

  // The text up to the matching ) or backtick, or to the end when there is none.
  function enclosed(rest, close) {
    let depth = 0;
    for (let i = 0; i < rest.length; i++) {
      if (close === ')' && rest[i] === '(') depth++;
      else if (rest[i] === close && depth-- === 0) return rest.slice(0, i);
    }
    return rest;
  }

  // Commands inside $(…), <(…), backticks, sh -c '…' and eval are checked too. A git push inside
  // sh -c or eval is blocked outright, since its quoting cannot be read reliably.
  const texts = [command];
  for (const m of command.matchAll(/\$\(|[<>]\(|`/g))
    texts.push(enclosed(command.slice(m.index + m[0].length), m[0] === '`' ? '`' : ')'));
  for (const m of command.matchAll(/\b(?:(?:ba|da|k|z)?sh(?:\s+[^\s;&|]+)*?\s+-[a-z]*c[a-z]*|(eval))\s+/g)) {
    const rest = command.slice(m.index + m[0].length);
    const script = m[1] ? rest.split('\n')[0] : (words(rest)[0] ?? '');
    if (/\bgit\b/.test(script) && /\bpush\b/.test(script))
      block('git push inside sh -c or eval is blocked. Run the git push directly so the guard can check it.');
    texts.push(script);
  }
  const segments = new Set(texts.flatMap(split));

  const isStaging = (s) => /(--env[ =]|-e )\s*staging\b/.test(s) || /CLOUDFLARE_ENV=staging\b/.test(s);

  // An unreadable folder or branch counts as main, so the push is blocked.
  function currentBranch(dir, gitDir) {
    try {
      const gitDirArgs = gitDir === undefined ? [] : ['--git-dir', gitDir];
      const branch = execFileSync('git', [...gitDirArgs, 'rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: dir,
        encoding: 'utf8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      return branch || 'main';
    } catch {
      return 'main';
    }
  }

  // Only segments that start with one of these tools (after env assignments, wrappers such as `command`, and a path)
  // are checked, so text such as a PR body or commit message that mentions a command is not blocked.
  const TOOL_START =
    /^[(\s]*(?:\w+=\S*\s+)*(?:(?:command|exec|env|nohup|sudo|time|then|do|else)\s+)*(?:\S*\/)?(git|gh|wrangler|npx|pnpm|npm|yarn|bunx|cf)\b/;

  function check(s) {
    const tool = s.match(TOOL_START)?.[1];
    if (!tool) return null;
    if (tool === 'git') return checkGit(s);
    if (tool === 'gh') return /^\S*\s*gh\s+pr\s+merge\b/.test(s.trim()) ? 'Merging PRs is for the user.' : null;
    return checkCloudflare(s);
  }

  // git global options that take the next word as their value (they also accept --opt=value).
  const GIT_VALUE_OPTS = new Set([
    '-C',
    '-c',
    '--git-dir',
    '--work-tree',
    '--namespace',
    '--super-prefix',
    '--config-env',
    '--attr-source',
  ]);

  function checkGit(s) {
    const t = words(s);
    let i = t.findIndex((w) => /(^|\/)git$/.test(w) && !w.includes('='));
    if (i < 0) return 'The guard could not find the git command in this segment. Write it plainly.';
    // Skip global options to reach the subcommand, following -C and --git-dir for the branch lookup.
    let dir = cwd;
    let gitDir;
    for (i++; i < t.length && t[i].startsWith('-'); i++) {
      const name = t[i].split('=')[0];
      const value = GIT_VALUE_OPTS.has(t[i]) ? (t[++i] ?? '') : t[i].slice(name.length + 1);
      if (name === '-C') dir = resolve(dir, value);
      if (name === '--git-dir') gitDir = value;
      if ((name === '-c' || name === '--config-env') && /^alias\./i.test(value))
        return 'Inline git aliases are blocked. Run the git command directly.';
    }
    if (t[i] !== 'push') return null;

    const args = t.slice(i + 1);
    const isForce = (a) =>
      /^(--force|--force-with-lease(=.*)?|--force-if-includes|-[a-z]*f[a-z]*)$/.test(a) || a.startsWith('+');
    if (/\s(--force|-f)(\s|$)/.test(s) || /\s\+\S+/.test(s) || args.some(isForce))
      return 'Force pushes are blocked. Push a new commit instead.';
    // Refspecs: words that are not options, option values or redirections.
    const refs = [];
    for (let k = 0; k < args.length; k++) {
      if (/^(-o|--push-option|--repo|--receive-pack|--exec)$/.test(args[k])) k++;
      else if (!args[k].startsWith('-') && !/^(\d*|&)[<>]/.test(args[k])) refs.push(args[k]);
    }
    if (
      args.some((a) => /^(--all|--mirror|--branches)$/.test(a)) ||
      refs.some((a) => a.includes('*') || /^\+?:$/.test(a))
    )
      return 'Pushing every branch (--all, --mirror, --branches, a glob or ":") is blocked because it can update main. Push one branch by name.';
    const plain = args.filter((a) => !a.startsWith('-'));
    if (plain.some((a) => /(^|:)(refs\/)?(heads\/)?main$/.test(a)))
      return 'Pushing to main is blocked. Push the feature branch and open a PR.';
    // Pushes the current branch: no refspec, HEAD or @ (with or without :<dst>), or a refspec built at run time.
    const pushesCurrent = refs.length < 2 || plain.some((a) => /^(head|@)(:|$)/i.test(a) || /[$`]/.test(a));
    if (pushesCurrent && currentBranch(dir, gitDir) === 'main')
      return `${dir} is on main, or its branch cannot be read (cd is not followed; git -C is). Push the branch by name: git push -u origin <branch>.`;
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
  block(
    `the guard failed (${why}), so the command is blocked. Check the hook input and command; if this keeps happening, ask the user.`,
  );
}
