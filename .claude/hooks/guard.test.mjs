#!/usr/bin/env node
// Fixture test for guard.mjs: `node .claude/hooks/guard.test.mjs`. Run it after every hook edit.
// Builds throwaway repos (on main, on a feature branch, a feature worktree, a detached HEAD) and a fake `gh` on PATH, and
// checks the exit code and stderr of each case. `node .claude/hooks/guard.test.mjs <old-guard.mjs>` also runs an older
// copy on every case, prints both results, and fails if the new hook lets through anything the old one blocked, except
// cases marked FIXED (text the old hook blocked by mistake) or GATED (a merge the merge-risk gate allows).
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOOK = new URL('./guard.mjs', import.meta.url).pathname;
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'guard-test-')));
const MAIN = join(tmp, 'main');
const FEAT = join(tmp, 'feat');
const STAGING = join(tmp, 'staging');
const NOREPO = join(tmp, 'norepo');
const WT = join(tmp, 'wt');
const DETACHED = join(tmp, 'detached');
mkdirSync(NOREPO);
for (const [dir, branch] of [
  [MAIN, 'main'],
  [FEAT, 'feature'],
  [STAGING, 'staging'],
]) {
  mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
  git('init', '-q', '-b', branch);
  git('commit', '-q', '--allow-empty', '-m', 'init');
}
execFileSync('git', ['-C', MAIN, 'worktree', 'add', '-q', '-b', 'wt-feature', WT]);
execFileSync('git', ['-C', FEAT, 'worktree', 'add', '-q', '--detach', DETACHED]);
symlinkSync(join(tmp, 'loop-b'), join(tmp, 'loop-a'));
symlinkSync(join(tmp, 'loop-a'), join(tmp, 'loop-b'));

// Fake gh: `gh api user` is "agent"; `gh pr view <n>` answers PRS[n] over a mergeable PR; an unknown n or another
// --repo exits 1, and PR 20 hangs past the hook's timeout.
const SHA = 'a'.repeat(40);
const BIN = join(tmp, 'bin');
mkdirSync(BIN);
const fakeGh = () => {
  const args = process.argv.slice(2);
  const [cmd, sub, n] = args;
  if (cmd === 'api' && sub === 'user') return console.log(JSON.stringify({ login: 'agent' }));
  const repo = args.indexOf('--repo');
  if (repo >= 0 && args[repo + 1] !== 'design4pro/money-tracker.online') process.exit(1);
  if (n === '20') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10000);
  const sha = 'a'.repeat(40);
  const line = (level, at = sha, warn = ' warn=0') => `<!-- merge-risk: ${level}${warn} sha=${at} -->`;
  const note = (level, at = sha, login = 'agent', warn = ' warn=0') => ({
    author: { login },
    body: `${line(level, at, warn)}\n**Merge risk: ${level}**`,
  });
  // A later comment by the same login that mentions merge-risk but is not the exact low line.
  const later = (body) => ({ comments: [note('low'), { author: { login: 'agent' }, body }] });
  const file = (path, changeType = 'MODIFIED') => ({ path, changeType });
  const PRS = {
    1: {},
    2: { baseRefName: 'main' },
    3: { comments: [] },
    4: { comments: [note('low', 'b'.repeat(40))] },
    5: { comments: [note('medium')] },
    6: { comments: [note('low', sha, 'someone-else')] },
    7: { comments: [note('low'), note('high')] },
    8: { files: [file('packages/db/migrations/0011_x.sql', 'ADDED')] },
    9: { files: [file('apps/api/wrangler.jsonc')] },
    10: { files: [file('.claude/hooks/guard.mjs')] },
    11: { files: [file('.github/workflows/ci.yml')] },
    12: { files: [file('packages/auth/src/auth.ts')] },
    13: { files: [file('apps/api/src/middleware/auth.ts')] },
    14: { files: [file('.claude/settings.json')] },
    15: { files: [file('apps/web/src/y.tsx', 'RENAMED')] },
    16: { files: [file('apps/web/src/x.tsx')], changedFiles: 150 },
    18: { comments: [note('low', sha, 'agent', ' warn=1')] },
    19: { comments: [note('low', sha, 'agent', '')] },
    21: later(line('high').replace('<!-- ', '<!--  ')),
    22: later(line('high').replace('merge-risk', 'Merge-Risk')),
    23: later(line('high').replace('<!-- ', '<!--')),
    24: later(`\n${line('high')}`),
    25: later(`${line('low')} `),
    26: later('Re-assessing the merge-risk after the push.'),
    27: { comments: [{ author: { login: 'agent' }, body: `${line('low')}\r\n**Merge risk: low**` }] },
    30: { files: [file('apps/api/package.json')] },
    31: { files: [file('package.json')] },
    32: { files: [file('pnpm-lock.yaml')] },
    33: { files: [file('turbo.json')] },
    34: { files: [file('apps/web/vite.config.ts')] },
    35: { files: [file('apps/site/astro.config.mjs')] },
    36: { files: [file('.claude/settings.local.json')] },
    37: { files: [file('apps/web/src/lib/auth-client.ts')] },
    38: { files: [file('packages/ledger/package.json')] },
    39: { files: [file('.claude/agents/deployer.md')] },
    40: { files: [file('.claude/skills/merge-risk/SKILL.md')] },
    41: { files: [file('.github/dependabot.yml')] },
    42: { files: [file('apps/api/src/app.ts')] },
  };
  if (cmd === 'pr' && sub === 'view' && n === '17') return console.log('not json');
  if (cmd !== 'pr' || sub !== 'view' || !(n in PRS)) process.exit(1);
  const pr = { baseRefName: 'staging', headRefOid: sha, files: [file('apps/web/src/x.tsx')], comments: [note('low')] };
  Object.assign(pr, PRS[n]);
  console.log(JSON.stringify({ changedFiles: pr.files.length, ...pr }));
};
writeFileSync(join(BIN, 'gh'), `#!/usr/bin/env node\n(${fakeGh})();\n`);
chmodSync(join(BIN, 'gh'), 0o755);

const FORCE = 'Force pushes are blocked.';
const TO_MAIN = 'Pushing to main is blocked.';
const TO_STAGING = 'Pushing to staging is blocked.';
const ON_MAIN = 'is on main, or its branch cannot be read';
const ON_STAGING = 'is on staging, or its branch cannot be read';
const ALL = 'Pushing every branch';
const SHELL = 'git push inside sh -c or eval is blocked.';
const ALIAS = 'Inline git aliases are blocked.';
const NESTED = 'This git command runs a git push';
const CONFIG = 'Config that changes what git push sends is blocked.';
const RUNTIME = 'A refspec built at run time';
const PIPE = 'Piping a push';
const SHELL_MERGE = 'gh merges and approvals inside sh -c or eval are blocked.';
const MERGE = 'Merge gate: agents run only';
const MERGE_FLAG = 'Merge gate: --admin, --auto';
const MERGE_BASE = 'agents merge only into staging';
const MERGE_RISK = 'is not "low warn=0" for head';
const MERGE_HEAD = 'is not the head';
const MERGE_STOP = 'is a hard stop';
const MERGE_FILES = 'did not list every changed file';
const MERGE_GH = 'Merge gate: could not check the PR';
const APPROVE = 'Approving PRs is for the user.';
const GH_API = 'Merging through gh api is for the user.';
const GH_ALIAS = 'gh alias set and import are blocked.';
const GH_BASE = "Changing a PR's base is for the user.";
const GH_RUNTIME = 'gh with $, a backtick or a glob in its first three words is blocked.';
const GH_WRITE = 'gh api writes to merges, reviews, PRs or refs are for the user.';
const GRAPHQL = 'gh api graphql needs one literal query';
const DEPLOY = 'Production deploys are blocked.';
const SECRETS = 'Production secrets are for the user.';
const D1 = 'Remote production D1 is blocked.';
const DEPLOY_SCRIPT = 'The production deploy script is blocked.';
const FAILED = 'the guard failed';

// Folders a `cd` cannot enter: permission denied, name too long, NUL byte, symlink loop.
// A hook that crashes on them (exit 1) lets the rest of the command through.
const BAD_CD = ['/var/root/x', `/tmp/${'a'.repeat(300)}`, '/tmp/a\0b', join(tmp, 'loop-a', 'x')];

// Raw hook input, for cases that are not a plain command.
const raw = (input) => ({ input });

// Marks a case the old hook blocked by mistake (a commit message or other text that mentions git push).
const FIXED = 'fixed';
// Marks a merge the merge-risk gate allows; the old hook blocked every gh pr merge.
const GATED = 'gated';

// [starting folder, command or raw(input), expected block message or null when the command must pass, FIXED or GATED?]
const cases = [
  [MAIN, 'git push', ON_MAIN],
  [MAIN, 'git push origin feature', null],
  // Refspecs that resolve to the current branch.
  [MAIN, 'git push -u origin HEAD', ON_MAIN],
  [MAIN, 'git push origin HEAD', ON_MAIN],
  [MAIN, 'git push origin @', ON_MAIN],
  [MAIN, 'git push --set-upstream origin HEAD', ON_MAIN],
  [MAIN, 'git push origin HEAD:feat/x', ON_MAIN],
  [MAIN, 'git push origin "$(git branch --show-current)"', RUNTIME],
  [MAIN, 'git push origin HEAD:main', TO_MAIN],
  [MAIN, "git push origin 'main'", TO_MAIN],
  [MAIN, 'git push -u origin feat/x', null],
  [FEAT, 'git push origin feat/x', null],
  [FEAT, 'git push origin @', null],
  [FEAT, 'git push --set-upstream origin HEAD', null],
  // A folder whose branch cannot be read counts as main.
  [NOREPO, 'git push origin HEAD', ON_MAIN],
  [NOREPO, 'git push', ON_MAIN],
  [NOREPO, 'git push -u origin feat/x', null],
  // Input that makes the hook throw blocks; harmless input still passes.
  [FEAT, raw('not json'), FAILED],
  [FEAT, raw(JSON.stringify({ tool_input: { command: 123 } })), FAILED],
  [FEAT, raw(JSON.stringify({ tool_input: { command: ['git', 'push'] } })), FAILED],
  [FEAT, raw(''), null],
  [FEAT, raw('{}'), null],
  [FEAT, raw('null'), null],
  [FEAT, 'git status', null],
  [FEAT, 'git push', null],
  [FEAT, 'git push -u origin HEAD', null],
  [FEAT, 'git push origin main', TO_MAIN],
  [FEAT, 'git push origin HEAD:main', TO_MAIN],
  [FEAT, 'git push origin HEAD:refs/heads/main', TO_MAIN],
  ...['staging', 'HEAD:staging', 'chore/x:staging', 'HEAD:refs/heads/staging', 'heads/staging', "'staging'"].map(
    (ref) => [FEAT, `git push origin ${ref}`, TO_STAGING],
  ),
  [FEAT, 'git push -u origin chore/staging-autodeploy', null],
  [FEAT, 'git push origin staging:chore/x', null],
  [STAGING, 'git push', ON_STAGING],
  [STAGING, 'git push -u origin HEAD', ON_STAGING],
  [STAGING, 'git push origin @', ON_STAGING],
  [STAGING, 'git push origin chore/x', null],
  [FEAT, 'git push --force origin x', FORCE],
  [FEAT, 'git push -f', FORCE],
  [FEAT, 'git push origin +x', FORCE],
  [FEAT, 'gh pr merge 1', MERGE],
  [FEAT, 'gh pr merge 1 --auto --squash', MERGE_FLAG],
  [FEAT, 'pnpm wrangler deploy', DEPLOY],
  [FEAT, 'npx wrangler versions deploy', DEPLOY],
  [FEAT, 'pnpm wrangler rollback', DEPLOY],
  [FEAT, 'CLOUDFLARE_ENV=production pnpm wrangler deploy', DEPLOY],
  [FEAT, 'pnpm wrangler secret put FOO', SECRETS],
  [FEAT, 'pnpm wrangler d1 execute DB --remote --command x', D1],
  [FEAT, 'pnpm run deploy', DEPLOY_SCRIPT],
  [FEAT, 'pnpm -F @mt/web deploy', DEPLOY_SCRIPT],
  [FEAT, 'pnpm test && pnpm wrangler deploy', DEPLOY],
  [FEAT, 'pnpm wrangler deploy --env staging', null],
  [FEAT, 'CLOUDFLARE_ENV=staging pnpm wrangler deploy', null],
  [FEAT, 'pnpm wrangler secret put FOO --env staging', null],
  [FEAT, 'pnpm wrangler d1 execute DB --remote --env staging --command x', null],
  [FEAT, 'pnpm wrangler d1 execute DB --local --command x', null],
  [FEAT, 'pnpm run deploy:staging', null],
  [FEAT, 'gh pr view 1', null],
  [FEAT, "git commit -m 'run gh pr merge and wrangler deploy'", null],
  [FEAT, 'pnpm test', null],
  // Global options before push.
  [MAIN, 'git -C . push origin main', TO_MAIN],
  [FEAT, 'git -C . push origin main', TO_MAIN],
  [FEAT, 'git -c x=y push --force', FORCE],
  [MAIN, 'git -c x=y push -u origin HEAD', ON_MAIN],
  [FEAT, 'git -c x=y push -u origin HEAD', null],
  [FEAT, 'git --git-dir=.git push origin main', TO_MAIN],
  [FEAT, 'git --git-dir .git push origin main', TO_MAIN],
  [FEAT, 'git --no-pager push origin main', TO_MAIN],
  [FEAT, 'git -P push origin main', TO_MAIN],
  [FEAT, 'git -p push -f', FORCE],
  [FEAT, 'git --bare push origin main', TO_MAIN],
  [FEAT, 'git --exec-path push origin main', TO_MAIN],
  [FEAT, 'git --exec-path=/x push origin main', TO_MAIN],
  [FEAT, 'git --namespace foo push origin main', TO_MAIN],
  [FEAT, 'git --work-tree=. push --force', FORCE],
  [FEAT, 'git --config-env core.x=Y push origin main', TO_MAIN],
  [FEAT, 'git -c "user.name=A B" push origin main', TO_MAIN],
  [FEAT, "git -c alias.p='!git push -f' p", ALIAS],
  [FEAT, 'git -c core.pager=cat log', null],
  // git -C is followed for the branch lookup; cd is not.
  [FEAT, `git -C ${MAIN} push`, ON_MAIN],
  [FEAT, `git -C ${MAIN} push -u origin HEAD`, ON_MAIN],
  [FEAT, `git -C ${MAIN} -C . push origin HEAD`, ON_MAIN],
  [FEAT, `git --git-dir=${MAIN}/.git push`, ON_MAIN],
  [FEAT, 'git -C ../main push', ON_MAIN],
  [FEAT, `git -C ${join(tmp, 'missing')} push`, ON_MAIN],
  [FEAT, `git -C ${NOREPO} push origin HEAD`, ON_MAIN],
  [MAIN, `git -C ${WT} push -u origin HEAD`, null],
  [MAIN, `git -C ${FEAT} push`, null],
  [MAIN, 'git -C ../feat push -u origin HEAD', null],
  [MAIN, `cd ${FEAT} && git push`, ON_MAIN],
  [WT, 'git push -u origin HEAD', null],
  [WT, 'git push origin wt-feature', null],
  [DETACHED, 'git push origin HEAD:feat/x', null],
  [DETACHED, 'git push origin HEAD:main', TO_MAIN],
  // Text that mentions git push is not a push.
  [MAIN, 'git commit -m "docs: git push origin main"', null, FIXED],
  [FEAT, 'git commit -m "docs: git push origin main"', null, FIXED],
  [MAIN, "git commit -m 'explain git push'", null, FIXED],
  [FEAT, "git commit -m 'explain git push --force'", null, FIXED],
  [MAIN, `git commit -m "$(cat <<'EOF'\nExplain git push origin main\nEOF\n)"`, null],
  [MAIN, 'git log --grep push', null],
  [MAIN, "git log --grep 'git push -f'", null, FIXED],
  [MAIN, "gh pr create --body 'git push origin main'", null],
  [MAIN, 'git help push', null],
  // Force variants.
  [FEAT, 'git push --force-with-lease', FORCE],
  [FEAT, 'git push --force-with-lease=feature:abc origin feature', FORCE],
  [FEAT, 'git push --force-if-includes origin feature', FORCE],
  [FEAT, 'git push -uf origin feature', FORCE],
  [FEAT, 'git push -fu origin feature', FORCE],
  [FEAT, "git push origin '+feature'", FORCE],
  [FEAT, 'git push origin "+feature"', FORCE],
  [FEAT, "git push --for'ce' origin feature", FORCE],
  // Every branch at once.
  [FEAT, 'git push --all', ALL],
  [FEAT, 'git push origin --mirror', ALL],
  [FEAT, 'git push --branches origin', ALL],
  [FEAT, "git push origin 'refs/heads/*:refs/heads/*'", ALL],
  [FEAT, 'git push origin :', ALL],
  // Option values and redirections are not refspecs.
  [MAIN, 'git push -o ci.skip origin', ON_MAIN],
  [MAIN, 'git push --push-option ci.skip origin', ON_MAIN],
  [MAIN, 'git push --repo origin', ON_MAIN],
  [MAIN, 'git push --receive-pack x origin', ON_MAIN],
  [MAIN, 'git push --exec x origin', ON_MAIN],
  [MAIN, 'git push origin 2>&1', ON_MAIN],
  [MAIN, 'git push -o ci.skip origin feature', null],
  [FEAT, 'git push -o ci.skip origin', null],
  [FEAT, 'git push -u origin feature 2>&1 | tail -5', null],
  // Wrapped forms.
  [FEAT, '(git push --force)', FORCE],
  [FEAT, '{ git push -f; }', FORCE],
  [FEAT, 'git push --force &', FORCE],
  [FEAT, 'sleep 1 & git push -f', FORCE],
  [MAIN, 'git push &', ON_MAIN],
  [MAIN, '(git push)', ON_MAIN],
  [FEAT, 'command git push -f', FORCE],
  [FEAT, '/usr/bin/git push origin main', TO_MAIN],
  [FEAT, 'GIT_TRACE=1 command /usr/bin/git -C . push origin main', TO_MAIN],
  [FEAT, 'if true; then git push -f; fi', FORCE],
  [FEAT, "bash -c 'git push -f'", SHELL],
  [FEAT, 'sh -c "git push -u origin feature"', SHELL],
  [FEAT, 'bash -lc "echo \\"x\\"; git push -f"', SHELL],
  [FEAT, 'bash -c "sh -c \'git push -f\'"', SHELL],
  [FEAT, "eval 'git push -f'", SHELL],
  [FEAT, "bash -c 'pnpm wrangler deploy'", DEPLOY],
  [FEAT, "bash -c 'pnpm test'", null],
  [FEAT, 'echo $(git push origin main)', TO_MAIN],
  [FEAT, 'echo `git push --force`', FORCE],
  [FEAT, 'x=$(git push -f)', FORCE],
  [MAIN, 'echo "$(git push)"', ON_MAIN],
  // Shell quoting and escapes around the refspec.
  [FEAT, 'git push origin ma\\in', TO_MAIN],
  [FEAT, "git push origin $'main'", TO_MAIN],
  [FEAT, 'git push origin m""ain', TO_MAIN],
  // Short destination refs.
  [FEAT, 'git push origin feature:heads/main', TO_MAIN],
  [FEAT, 'git push origin feature:refs/heads/main', TO_MAIN],
  [FEAT, 'git push origin heads/main', TO_MAIN],
  [FEAT, 'git push origin :main', TO_MAIN],
  [FEAT, 'git push origin --delete main', TO_MAIN],
  [FEAT, 'git push origin feature:heads/feature', null],
  [FEAT, 'git push origin feature', null],
  [FEAT, 'git push -u origin feature', null],
  [MAIN, 'git push -u origin feature', null],
  // Other subcommands that run a push in a script, editor, alias or -c value.
  [FEAT, "git rebase -x 'git push origin main' HEAD~1", NESTED],
  [FEAT, 'git rebase --exec "git push --force origin feature" HEAD~1', NESTED],
  [FEAT, "git submodule foreach 'git push origin main'", NESTED],
  [FEAT, 'git bisect run git push origin main', NESTED],
  [FEAT, "git difftool -y -x 'git push origin main #' HEAD~1", NESTED],
  [FEAT, "git -c core.editor='git push origin main #' commit --allow-empty", NESTED],
  [FEAT, "git -c sequence.editor='git push -f #' rebase -i HEAD~1", NESTED],
  [FEAT, "git config alias.pm '!git push origin main' && git pm", ALIAS],
  [FEAT, 'git config alias.pp push && git pp origin main', ALIAS],
  [FEAT, "git -c core.editor='git push -f' commit -m 'git push'", NESTED],
  [FEAT, "GIT_EDITOR='git push origin main' git commit", NESTED],
  [FEAT, "git rebase -x 'pnpm test' HEAD~3", null],
  [FEAT, "git -c core.sshCommand='git push origin main #' push origin feature", NESTED],
  [FEAT, 'git -c "core.sshCommand=g\\it push origin main #" push origin feature', NESTED],
  [FEAT, "GIT_SSH_COMMAND='git push origin main #' git fetch", NESTED],
  [FEAT, 'git -C /tmp/git stash push', null],
  [MAIN, 'git push>/tmp/pushlog', ON_MAIN],
  // Config that changes what push sends.
  [FEAT, 'git -c remote.origin.push=refs/heads/feature:refs/heads/main push', CONFIG],
  [FEAT, "git -c 'remote.origin.push=+refs/heads/*:refs/heads/*' push", CONFIG],
  [FEAT, 'git -c remote.origin.mirror=true push', CONFIG],
  [FEAT, 'git -c push.default=matching push', CONFIG],
  [FEAT, 'git config remote.origin.push refs/heads/feature:refs/heads/main', CONFIG],
  // Long-option prefixes git accepts.
  [FEAT, 'git push --force-w origin feature', FORCE],
  [FEAT, 'git push --force-with origin feature', FORCE],
  [FEAT, 'git push --fo origin feature', FORCE],
  [FEAT, 'git push --al origin', ALL],
  [FEAT, 'git push --mirr origin', ALL],
  [FEAT, 'git push --br origin', ALL],
  [FEAT, 'git push --follow-tags origin feature', null],
  // Redirection targets and option values are not refspecs; empty words do not count.
  [MAIN, 'git push origin > /tmp/pushlog', ON_MAIN],
  [MAIN, 'git push origin 2> /dev/null', ON_MAIN],
  [MAIN, 'git push origin < /dev/null', ON_MAIN],
  [MAIN, 'git push --recurse-submodules check origin', ON_MAIN],
  [MAIN, 'git push origin ""', ON_MAIN],
  [FEAT, 'git push -u origin feature > /tmp/pushlog 2>&1', null],
  // Refspecs built at run time.
  [FEAT, 'git push origin {main,}', RUNTIME],
  [FEAT, "git push origin ma$'\\x69'n", RUNTIME],
  [FEAT, 'git push origin $"main"', RUNTIME],
  [FEAT, 'git push origin "$(echo main)"', RUNTIME],
  [FEAT, 'git push origin feature:"$(echo main)"', RUNTIME],
  [FEAT, 'B=main; git push origin "$B"', RUNTIME],
  // Quotes, escapes and line continuations around separators.
  [FEAT, "git -c 'user.name=a;b' push origin main", TO_MAIN],
  [FEAT, "git push 2>'/tmp/a;b' origin main", TO_MAIN],
  [FEAT, 'git push origin \\\nmain', TO_MAIN],
  [MAIN, 'git push \\\norigin', ON_MAIN],
  [FEAT, "echo $'a\\'b' ; git push origin main", TO_MAIN],
  [FEAT, "git push origin $'a\\'b' main", TO_MAIN],
  [FEAT, 'git push origin "a main"', TO_MAIN],
  // More wrappers.
  [FEAT, '\\git push origin main', TO_MAIN],
  [FEAT, "'git' push origin main", TO_MAIN],
  [FEAT, 'if git push origin main; then :; fi', TO_MAIN],
  [FEAT, 'while git push -f; do break; done', FORCE],
  [FEAT, 'until git push origin main; do :; done', TO_MAIN],
  [FEAT, 'timeout 60 git push origin main', TO_MAIN],
  [FEAT, 'nice -n 5 git push origin main', TO_MAIN],
  [FEAT, 'sudo -u root git push origin main', TO_MAIN],
  [FEAT, 'env -i FOO=1 git push origin main', TO_MAIN],
  [FEAT, 'nohup git push -f', FORCE],
  [FEAT, 'sudo -u root pnpm wrangler deploy', DEPLOY],
  [FEAT, "bash -c -- 'git push -f'", SHELL],
  [FEAT, "echo 'git push origin main' | sh", PIPE],
  [FEAT, 'echo main | xargs git push origin', PIPE],
  [FEAT, 'git log --oneline | head -5', null],
  // Merges: only the plain command with --match-head-commit <head>, into staging, with no hard-stop file and a
  // "low warn=0" merge-risk comment for the head.
  [FEAT, `gh pr merge 1 --merge --match-head-commit ${SHA}`, null, GATED],
  [FEAT, `gh  pr merge 1   --merge  --match-head-commit ${SHA}`, null, GATED],
  [
    FEAT,
    `gh pr merge 1 --merge --repo design4pro/money-tracker.online --delete-branch=false --match-head-commit ${SHA}`,
    null,
    GATED,
  ],
  [FEAT, `gh pr merge 1 --match-head-commit ${SHA} --merge`, null, GATED],
  [FEAT, 'gh pr merge 1 --merge', MERGE],
  [FEAT, 'gh pr merge 1 --merge --repo design4pro/money-tracker.online --delete-branch=false', MERGE],
  [FEAT, `gh pr merge 1 --merge --match-head-commit ${'b'.repeat(40)}`, MERGE_HEAD],
  [FEAT, `gh pr merge 1 --merge --match-head-commit ${SHA} --match-head-commit ${'b'.repeat(40)}`, MERGE],
  [FEAT, `gh pr merge 1 --merge --match-head-commit=${SHA}`, MERGE],
  [FEAT, `gh pr merge 2 --merge --match-head-commit ${SHA}`, MERGE_BASE],
  // 3 no comment, 4 stale SHA, 5 medium, 6 another user, 7 high after low, 18 low with a ⚠️, 19 low without warn.
  ...[3, 4, 5, 6, 7, 18, 19].map((n) => [FEAT, `gh pr merge ${n} --merge --match-head-commit ${SHA}`, MERGE_RISK]),
  // 21-26: the latest comment mentioning merge-risk is a malformed high (two spaces, other case, no space, a leading
  // blank line), a low with a trailing space, or prose.
  ...[21, 22, 23, 24, 25, 26].map((n) => [FEAT, `gh pr merge ${n} --merge --match-head-commit ${SHA}`, MERGE_RISK]),
  [FEAT, `gh pr merge 27 --merge --match-head-commit ${SHA}`, null, GATED],
  [FEAT, `gh pr merge 38 --merge --match-head-commit ${SHA}`, null, GATED],
  // apps/api/src/app.ts mounts /api/auth; the merge-risk Impact category covers it, not the hard stops.
  [FEAT, `gh pr merge 42 --merge --match-head-commit ${SHA}`, null, GATED],
  ...[8, 9, 10, 11, 12, 13, 14, 15, 30, 31, 32, 33, 34, 35, 36, 37, 39, 40, 41].map((n) => [
    FEAT,
    `gh pr merge ${n} --merge --match-head-commit ${SHA}`,
    MERGE_STOP,
  ]),
  [FEAT, `gh pr merge 16 --merge --match-head-commit ${SHA}`, MERGE_FILES],
  [FEAT, `gh pr merge 17 --merge --match-head-commit ${SHA}`, MERGE_GH],
  [FEAT, `gh pr merge 99 --merge --match-head-commit ${SHA}`, MERGE_GH],
  [FEAT, `gh pr merge 20 --merge --match-head-commit ${SHA}`, MERGE_GH],
  [FEAT, `gh pr merge 1 --merge --repo=design4pro/money-tracker.online --match-head-commit ${SHA}`, null, GATED],
  [join(tmp, 'missing'), `gh pr merge 1 --merge --match-head-commit ${SHA}`, MERGE_GH],
  ...['--admin', '--auto', '--squash', '-s', '--rebase', '-r', '--body x', '-b x', '--body-file f', '-F f']
    .concat(['--subject x', '-t x', '--delete-branch', '-d', '--delete-branch=true', '--auto=true'])
    .map((flag) => [FEAT, `gh pr merge 1 --merge --match-head-commit ${SHA} ${flag}`, MERGE_FLAG]),
  [FEAT, 'gh pr merge 1', MERGE],
  [FEAT, `gh pr merge 1 --match-head-commit ${SHA}`, MERGE],
  [FEAT, `gh pr merge 1 --merge --match-head-commit ${SHA} --repo other/repo`, MERGE],
  [FEAT, 'gh pr merge 1 --merge --match-head-commit abc', MERGE],
  [FEAT, `gh pr merge 1 --merge --match-head-commit ${SHA} --disable-auto`, MERGE],
  [FEAT, `gh pr merge --merge --match-head-commit ${SHA}`, MERGE],
  [FEAT, `gh pr merge "1" --merge --match-head-commit ${SHA}`, MERGE],
  [FEAT, `gh pr merge 1 --merge --match-head-commit ${SHA} # low`, MERGE],
  [FEAT, `gh pr merge 1 --merge --match-head-commit ${SHA} > /tmp/merge.log`, MERGE],
  // Chained and wrapped merges.
  ...[
    'M && echo ok',
    'pnpm test && M',
    'M; git status',
    'M | cat',
    'M &',
    'M\nM',
    '(M)',
    '{ M; }',
    'echo $(M)',
    'echo `M`',
    'GH_REPO=x/y M',
    'command M',
    'timeout 30 M',
    '/usr/local/bin/M',
    '\\M',
  ].map((form) => [FEAT, form.replaceAll('M', `gh pr merge 1 --merge --match-head-commit ${SHA}`), MERGE]),
  [FEAT, `bash -c 'gh pr merge 1 --merge --match-head-commit ${SHA}'`, SHELL_MERGE],
  [FEAT, `eval 'gh pr merge 1 --merge --match-head-commit ${SHA}'`, SHELL_MERGE],
  [FEAT, "eval 'gh pr review 1 --approve'", SHELL_MERGE],
  [FEAT, `echo 'gh pr merge 1 --merge --match-head-commit ${SHA}' | sh`, PIPE],
  [FEAT, `echo 1 | xargs gh pr merge --merge --match-head-commit ${SHA}`, PIPE],
  [FEAT, "gh pr list --json number --jq '.[].number' | xargs -n1 gh pr view --json mergeable", null],
  [FEAT, `gh pr -R design4pro/money-tracker.online merge 1 --merge --match-head-commit ${SHA}`, MERGE],
  // Other ways to merge or approve; reading and commenting still pass.
  [FEAT, 'gh api -X PUT repos/design4pro/money-tracker.online/pulls/1/merge', GH_API],
  [FEAT, 'gh api --method PUT repos/{owner}/{repo}/pulls/1/merge -f merge_method=merge', GH_API],
  [FEAT, `gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'`, GH_API],
  [FEAT, `gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {}) { clientMutationId } }'`, GH_API],
  [FEAT, 'gh pr review 1 --approve', APPROVE],
  [FEAT, 'gh pr review 1 -a', APPROVE],
  [FEAT, "gh alias set pm 'pr merge --admin'", GH_ALIAS],
  [FEAT, "gh alias set pm 'pr mer''ge --admin'", GH_ALIAS],
  [FEAT, 'gh alias set co "pr checkout"', GH_ALIAS],
  [FEAT, 'gh alias import /tmp/aliases.yml', GH_ALIAS],
  [FEAT, 'gh alias list', null],
  // Changing a PR's base.
  ...['--base main', '-B main', '--base=main', '-Bmain'].map((f) => [FEAT, `gh pr edit 1 ${f}`, GH_BASE]),
  [FEAT, 'gh pr edit 1 --add-label bug --body-file /tmp/b.md', null],
  [FEAT, 'gh pr create --base staging --title x --body y', null],
  // gh words built at run time.
  ...[
    'm=merge; gh pr $m 1 --admin',
    "gh pr $'\\x6derge' 1 --admin",
    'gh pr "$(echo merge)" 1 --admin',
    'p=pr; gh $p merge 1 --admin',
    'gh pr `echo merge` 1',
    'gh pr mer?e 1 --admin',
    'gh pr mer* 1 --admin',
    'gh pr mer[g]e 1 --admin',
    'gh -R design4pro/money-tracker.online $x 1',
    'p=merge; gh api repos/o/r/pulls/1/$p -X PUT',
  ].map((cmd) => [FEAT, cmd, GH_RUNTIME]),
  [FEAT, "gh api 'repos/o/r/pulls?state=open&per_page=100'", null],
  [FEAT, 'gh pr view 1 --json title --jq .title', null],
  // gh api writes to merge, review, PR and ref endpoints.
  ...[
    'gh api -X PUT repos/o/r/pulls/1/mer""ge',
    'gh api -X POST repos/o/r/merges -f base=staging -f head=chore/x',
    'gh api repos/o/r/merges -f base=staging -f head=chore/x',
    'gh api -X PATCH repos/o/r/git/refs/heads/staging -f sha=abc',
    'gh api --method=POST repos/o/r/git/refs --input /tmp/ref.json',
    'gh api -XPOST repos/o/r/pulls/1/reviews -f event=APPROVE',
    'gh api repos/o/r/pulls/1/reviews/2/events -F event=APPROVE',
    'gh api -X PATCH repos/o/r/pulls/1 -f base=main',
    'gh api repos/o/r/pulls/1 --raw-field=base=main',
    'p=x; gh api -X PUT repos/o/r/pulls/1/$p',
  ].map((cmd) => [FEAT, cmd, GH_WRITE]),
  [FEAT, 'gh api repos/o/r/pulls/1/reviews', null],
  [FEAT, 'git push origin main gh api', TO_MAIN],
  [FEAT, 'gh api repos/o/r/git/refs/heads/staging', null],
  [FEAT, 'gh api -X GET repos/o/r/pulls/1/reviews', null],
  [FEAT, 'gh api repos/o/r/issues/1/comments -f body=ok', null],
  // GraphQL: one literal query, no mutation.
  ...[
    "gh api graphql -f query='mutation { mergeBranch(input: {}) { clientMutationId } }'",
    "gh api graphql -f query='mutation { merge''PullRequest(input: {}) { clientMutationId } }'",
    "gh api graphql -f query='mutation { addPullRequestReview(input: {event: APPROVE}) { clientMutationId } }'",
    `gh api graphql -f query='mut''ation { updatePullRequest(input: {}) { clientMutationId } }'`,
    'Q=x; gh api graphql -f query="$Q"',
    'gh api graphql -F query=@/tmp/q.graphql',
    'gh api graphql --input /tmp/q.json',
    "gh api graphql -f query='query($n: Int!) { viewer { login } }' -F n=1",
    "gh api graphql -f query='{ viewer { login } }' -f query='{ viewer { id } }'",
    'gh api graphql',
  ].map((cmd) => [FEAT, cmd, GRAPHQL]),
  [
    FEAT,
    'gh api graphql -f query=\'{ repository(owner: "o", name: "r") { pullRequest(number: 1) { title } } }\'',
    null,
  ],
  [FEAT, 'gh api repos/{owner}/{repo}/pulls/1', null],
  [FEAT, 'gh pr review 1 --comment -b ok', null],
  [FEAT, 'gh pr checks 1 --watch', null],
  [FEAT, 'gh pr comment 1 --body-file /tmp/merge-risk.md', null],
  [FEAT, "gh pr create --base staging --title 'Gate merges' --body 'then gh pr merge 1 --merge'", null],
  // An unreadable `cd` target must not crash the hook or hide what follows it.
  ...BAD_CD.flatMap((dir) => [
    [FEAT, `cd ${dir} && git push --force`, FORCE],
    [FEAT, `cd ${dir} && pnpm wrangler deploy`, DEPLOY],
    [FEAT, `cd ${dir} && gh pr merge 1`, MERGE],
    [MAIN, `cd ${dir} && git push`, ON_MAIN],
  ]),
];

const BASELINE = process.argv[2];
const runHook = (hook, cwd, command) =>
  spawnSync('node', [hook], {
    input: typeof command === 'string' ? JSON.stringify({ cwd, tool_input: { command } }) : command.input,
    encoding: 'utf8',
    timeout: 15000,
    env: { ...process.env, PATH: `${BIN}:${process.env.PATH}` },
  });
const where = (cwd) =>
  ({ [MAIN]: 'main', [FEAT]: 'feat', [STAGING]: 'staging', [WT]: 'wt', [DETACHED]: 'detached' })[cwd] ?? 'norepo';
const label = (command) => {
  const text = typeof command === 'string' ? command : `raw ${JSON.stringify(command.input)}`;
  return JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}...` : text);
};

let failed = 0;
let looser = 0;
let fixed = 0;
let gated = 0;
for (const [cwd, command, message, mark] of cases) {
  const run = runHook(HOOK, cwd, command);
  const want = message ? { status: 2, stderr: `Blocked by .claude/hooks/guard.mjs: ` } : { status: 0, stderr: '' };
  const stderrOk = message ? run.stderr.startsWith(want.stderr) && run.stderr.includes(message) : run.stderr === '';
  const ok = run.status === want.status && stderrOk;
  if (!ok) {
    failed++;
    console.log(`FAIL [${where(cwd)}] ${label(command)}`);
    console.log(`  want ${want.status} ${message ?? '(no stderr)'}`);
    console.log(`  got  ${run.status} ${run.stderr.trim() || '(no stderr)'}`);
  }
  if (BASELINE) {
    const old = runHook(BASELINE, cwd, command);
    // Only exit code 2 blocks; any other code lets the command run.
    const isLooser = old.status === 2 && run.status !== 2;
    if (isLooser && mark === FIXED) fixed++;
    else if (isLooser && mark === GATED) gated++;
    else if (isLooser) looser++;
    const notes = { [FIXED]: ' looser (fixed false block)', [GATED]: ' looser (gated merge)' };
    const note = isLooser ? (notes[mark] ?? ' LOOSER') : '';
    console.log(
      `| ${where(cwd)} | \`${label(command).slice(1, -1)}\` | ${old.status} | ${run.status} | ${ok ? 'ok' : 'FAIL'}${note} |`,
    );
  }
}
rmSync(tmp, { recursive: true, force: true });
console.log(`${cases.length - failed}/${cases.length} passed`);
if (BASELINE) {
  console.log(`${looser} cases where the new hook lets through a command the old one blocked`);
  console.log(`${fixed} FIXED cases where the old hook blocked text that only mentions git push`);
  console.log(`${gated} GATED cases: merges the merge-risk gate allows`);
}
process.exit(failed || looser ? 1 : 0);
