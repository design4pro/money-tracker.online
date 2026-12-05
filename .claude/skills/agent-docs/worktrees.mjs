#!/usr/bin/env node
// Lists this repo's worktrees and the agent dev servers on ports 5180-5229, then prints the commands that would clean
// them up. It changes nothing: it runs only `git --version`, `worktree list`, `status`, `merge-base`, `rev-list`,
// `log`, `gh pr list` and `lsof`, each through execFileSync with a fixed argument array; the user decides what to run.
//   node .claude/skills/agent-docs/worktrees.mjs [--gh] [--base <ref>]
// --gh adds each branch's PR state; --base is the branch merges land in (default origin/develop). A branch counts as
// merged only on evidence beyond ancestry: a merge commit brought its tip into the base (the tip is an ancestor of the
// base but off its first-parent line), or, with --gh, its PR merged at that tip. A tip on the first-parent line is a
// branch cut from the base with no commits of its own, kept as fresh even after the base moves on.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { join, sep, dirname } from 'node:path';

const args = process.argv.slice(2);
const withGh = args.includes('--gh');
const base = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'origin/develop';
const PORTS = '5180-5229';

/** Runs a command; returns its stdout, or null with the reason when it fails or is missing. */
function run(cmd, argv, cwd) {
  try {
    return { out: execFileSync(cmd, argv, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) };
  } catch (error) {
    return { out: null, missing: error.code === 'ENOENT', status: error.status };
  }
}
// --no-optional-locks keeps `git status` from refreshing the index, so even that stays read-only.
const git = (argv, cwd) => run('git', ['--no-optional-locks', ...argv], cwd).out;
const version = git(['--version'])?.trim() ?? 'no git';
const [major, minor] = (version.match(/(\d+)\.(\d+)/) ?? [0, 0, 0]).slice(1).map(Number);
if (major < 2 || (major === 2 && minor < 36)) {
  console.error(`worktrees.mjs: needs git 2.36 or later (for \`git worktree list -z\`), found: ${version}`);
  process.exit(1);
}
const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};
const quote = (s) => (/^[\w./@:+=-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`);

function worktrees() {
  const out = git(['worktree', 'list', '--porcelain', '-z']);
  if (out === null) {
    console.error('worktrees.mjs: not inside a git repository');
    process.exit(1);
  }
  return out
    .split('\0\0')
    .filter(Boolean)
    .map((record) => {
      const wt = {};
      for (const field of record.split('\0')) {
        const [key, ...rest] = field.split(' ');
        wt[key] = rest.length ? rest.join(' ') : true;
      }
      return {
        path: wt.worktree,
        sha: wt.HEAD,
        branch: typeof wt.branch === 'string' ? wt.branch.replace(/^refs\/heads\//, '') : null,
        locked: wt.locked !== undefined,
        prunable: wt.prunable !== undefined,
      };
    });
}

function reviewEnvRole(path) {
  try {
    const owner = JSON.parse(readFileSync(join(path, '.design-review/env/owner.json'), 'utf8'));
    return owner.createdBy === 'review-env' ? String(owner.role) : null;
  } catch {
    return null;
  }
}

/** The branch's latest PR as `{ text, open, mergedAt }`, where mergedAt is the head SHA of a merged PR. */
function pr(branch) {
  const json = ['--json', 'number,state,headRefOid', '--limit', '1'];
  const res = run('gh', ['pr', 'list', `--head=${branch}`, '--state', 'all', ...json]);
  if (res.out === null) return { text: 'PR unknown (gh missing or not logged in)' };
  const [found] = JSON.parse(res.out);
  if (!found) return { text: 'no PR' };
  const { number, state, headRefOid } = found;
  return { text: `PR #${number} ${state}`, open: state === 'OPEN', mergedAt: state === 'MERGED' && headRefOid };
}

function servers() {
  const res = run('lsof', ['-nP', `-iTCP:${PORTS}`, '-sTCP:LISTEN', '-Fpn']);
  if (res.missing) return null;
  const found = [];
  let pid = null;
  for (const line of (res.out ?? '').split('\n')) {
    if (line.startsWith('p')) pid = line.slice(1);
    const port = line.startsWith('n') && line.match(/:(\d+)$/);
    if (port && !found.some((s) => s.pid === pid && s.port === port[1])) found.push({ pid, port: port[1] });
  }
  for (const server of found) {
    const cwd = run('lsof', ['-a', '-p', server.pid, '-d', 'cwd', '-Fn']).out ?? '';
    server.cwd =
      cwd
        .split('\n')
        .find((l) => l.startsWith('n'))
        ?.slice(1) ?? '?';
  }
  return found;
}

const all = worktrees();
const here = real(process.cwd());
const inside = (dir, path) => dir === path || dir.startsWith(path + sep);
const current = all.filter((wt) => inside(here, real(wt.path))).sort((a, b) => b.path.length - a.path.length)[0];
const listed = all.slice(1).filter((wt) => wt !== current);
const baseSha = git(['log', '-1', '--format=%H', '--end-of-options', base])?.trim();
const firstParents = baseSha && git(['rev-list', '--first-parent', '--end-of-options', baseSha]);
const mainline = new Set(firstParents?.split('\n'));

const canonical = join(dirname(all[0].path), 'money-tracker.online.worktrees');
const lines = [];
const commands = { kill: [], remove: [], branch: [], prune: [], keep: [] };
const removable = new Set();
for (const wt of listed) {
  const facts = [wt.branch ?? 'detached'];
  facts.push(dirname(wt.path) === canonical ? 'sibling' : 'legacy location');
  let keep = null;
  if (wt.prunable) {
    facts.push('directory missing');
    commands.prune.push('git worktree prune');
    lines.push(`${wt.path}  ${facts.join(', ')}`);
    continue;
  }
  const dirty = (git(['status', '--porcelain'], wt.path) ?? '').split('\n').filter(Boolean).length;
  const role = reviewEnvRole(wt.path);
  let merged = null;
  let prInfo = {};
  if (wt.branch && baseSha) {
    const isAncestor = git(['merge-base', '--is-ancestor', '--end-of-options', wt.sha, baseSha]) !== null;
    prInfo = withGh ? pr(wt.branch) : {};
    if (!isAncestor) merged = 'open';
    else if ((firstParents && !mainline.has(wt.sha)) || prInfo.mergedAt === wt.sha) merged = 'merged';
    else merged = 'fresh';
    facts.push(merged);
    if (withGh) facts.push(prInfo.text);
  }
  facts.push(`dirty ${dirty}`);
  if (wt.locked) facts.push('locked');
  if (role) facts.push(`review-env ${role}`);
  facts.push(`last commit ${git(['log', '-1', '--format=%cs', '--end-of-options', wt.sha])?.trim() ?? '?'}`);
  lines.push(`${wt.path}  ${facts.join(', ')}`);

  if (wt.locked) keep = 'locked';
  else if (dirty) keep = `${dirty} uncommitted path${dirty === 1 ? '' : 's'}`;
  else if (role) commands.remove.push(`node .claude/skills/review-env/review-env.mjs down ${quote(wt.path)}`);
  else if (!wt.branch) keep = 'detached';
  else if (merged !== 'merged')
    keep = merged === 'fresh' ? `fresh, no commits of its own on ${base}` : 'branch not merged';
  else if (prInfo.open) keep = 'PR open';
  else {
    removable.add(real(wt.path));
    commands.remove.push(`git worktree remove ${quote(wt.path)}`);
    commands.branch.push(`git branch -d -- ${quote(wt.branch)}`);
  }
  if (keep) commands.keep.push(`keep — ${wt.path} — ${keep}`);
}

console.log(`Worktrees (${listed.length}; the main checkout and this one are left out)`);
console.log(lines.length ? lines.join('\n') : '  none');
console.log(`\nServers on ${PORTS}`);
const found = servers();
if (found === null) console.log('servers: not checked (no lsof)');
else if (!found.length) console.log('  none');
for (const server of found ?? []) {
  console.log(`port ${server.port}  pid ${server.pid}  cwd ${server.cwd}`);
  if ([...removable].some((path) => inside(real(server.cwd), path))) commands.kill.push(`kill ${server.pid}`);
}
console.log('\nCommands for the user (this script ran none of them)');
const out = [...commands.kill, ...commands.remove, ...commands.branch, ...new Set(commands.prune), ...commands.keep];
console.log(out.length ? out.join('\n') : '  none');
