#!/usr/bin/env node
// Fixture test for guard.mjs: `node .claude/hooks/guard.test.mjs`. Run it after every hook edit.
// Builds throwaway repos (primary checkouts on main, a feature branch and staging; linked worktrees on a branch and at a
// detached HEAD) and a fake `gh` on PATH, and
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
const DEVELOP = join(tmp, 'develop');
const NOREPO = join(tmp, 'norepo');
const WT = join(tmp, 'wt');
const DETACHED = join(tmp, 'detached');
mkdirSync(NOREPO);
for (const [dir, branch] of [
  [MAIN, 'main'],
  [FEAT, 'feature'],
  [STAGING, 'staging'],
  [DEVELOP, 'develop'],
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
    43: { files: [file('CLAUDE.md')] },
    44: { files: [file('.mcp.json')] },
    45: { files: [file('.agents/skills/shadcn/SKILL.md')] },
    46: { files: [file('legacy/moneymatter/x.py')] },
    47: { files: [file('NOTICE.md')] },
    48: { files: [file('LICENSE')] },
    49: { files: [file('docs/legacy/CLAUDE.md')] },
    50: { files: [file('LICENSING.md')] },
  };
  if (cmd === 'pr' && sub === 'view' && n === '17') return console.log('not json');
  if (cmd !== 'pr' || sub !== 'view' || !(n in PRS)) process.exit(1);
  const pr = { baseRefName: 'develop', headRefOid: sha, files: [file('apps/web/src/x.tsx')], comments: [note('low')] };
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
const MERGE_BASE = 'agents merge only into develop';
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
const DEPLOY = 'Manual deploys are blocked.';
const SECRETS = 'Production secrets are for the user.';
const D1 = 'Remote D1 is blocked for agents.';
const DEPLOY_SCRIPT = 'Manual deploy scripts are blocked.';
const FAILED = 'the guard failed';
const DISCARD = 'discards uncommitted work, so it is blocked in a primary checkout';
const BRANCH_D = 'Force-deleting a branch';
const WT_FORCE = 'git worktree remove --force discards uncommitted work';
const PUSH_DELETE = 'Deleting a remote branch';
const WRANGLER_DELETE = 'wrangler deletes';
const GH_ADMIN = "is not on the guard's list of reviewed gh commands";
const GH_TOKEN = 'Printing the gh token is blocked.';
const API_WRITE = 'gh api writes are for the user: agents call gh api as a GET';
const SECRET = 'Reading secret files';
const PIPE_MAIN = 'Piping into sh, bash, zsh or xargs git is blocked in a primary checkout';
// Every reason for an action that is the user's, and the crash reason, ends with this line.
const USER_RUN = 'You can run it yourself with `! <command>`';
const USER_ONLY = new Set([
  ...[
    'Pushing to develop is blocked.',
    'is on develop, or its branch cannot be read',
    FORCE,
    TO_MAIN,
    TO_STAGING,
    ON_MAIN,
    ON_STAGING,
    ALL,
    PUSH_DELETE,
    BRANCH_D,
    WT_FORCE,
    DISCARD,
  ],
  ...[MERGE, MERGE_FLAG, MERGE_BASE, MERGE_RISK, MERGE_HEAD, MERGE_STOP, MERGE_FILES, MERGE_GH],
  ...[APPROVE, GH_API, GH_ALIAS, GH_BASE, GH_WRITE, GRAPHQL, GH_ADMIN, GH_TOKEN, API_WRITE],
  ...[DEPLOY, SECRETS, D1, DEPLOY_SCRIPT, WRANGLER_DELETE, SECRET, PIPE_MAIN, FAILED, USER_RUN],
]);

// Two commit commands from agent transcripts whose message names a secret file on a later line.
const REAL_COMMITS = [
  'git add src/lib/__tests__/plans.test.ts && git commit -q -m "test(plans): assert requirePrice against the build, not the machine\n\nThe unconfigured-product case asserted a fact about the machine the suite runs\non: with VITE_POLAR_PRODUCT_* filled in from .env.local the ids are inlined by\nVite and requirePrice no longer throws, so a developer with a configured Polar\nsandbox got a red pnpm test.\n\nRead priceFor() first for each plan and interval, then assert the branch it\nselects: a null productId must throw MissingProductError naming its\nVITE_POLAR_PRODUCT_<PLAN>_<INTERVAL> variable, a configured one must be handed\nback unchanged. The free tier keeps its own case." && git log --oneline -1',
  'git commit -q -m "Cut agent token spend: shared review env and seed, section-only reads, batched retros\n\n- review-env skill: one command makes a detached worktree, copies .dev.vars with every agent port\n  trusted, installs, migrates, starts the dev server on the role\'s port, and can seed data; down\n  stops it and removes the worktree.\n- seed.mts signs up a throwaway user through /api with no browser and creates realistic data\n  (every account type, six months, transfers, an overspent budget line, every goal state,\n  recurring payments; --extreme for long names and 11-digit amounts). It also writes a Playwright\n  storage state.\n- Designer, ui-critic, tester and verifier use them instead of building their own. Designer and\n  ui-critic measure with scripts and open only the screenshots they need. Later rounds review\n  only new commits.\n- Agents read only the DESIGN.md / PARITY.md sections their task touches.\n- One retro per feature or per day, in one PR; none for docs-only or agent-only PRs." && git push -q -u origin chore/agents-token-budget 2>&1 | tail -2; git log --oneline -1',
];

// Commands the verifier found blocked when they were only text: [folder, command, its block reason when it runs].
const PROBES = [
  [FEAT, 'gh workflow run ci.yml', GH_ADMIN],
  [FEAT, 'gh secret set X', GH_ADMIN],
  [FEAT, 'git branch -D x', BRANCH_D],
  [FEAT, 'wrangler d1 delete db', WRANGLER_DELETE],
  [FEAT, 'cat .dev.vars', SECRET],
  [MAIN, 'git reset --hard', DISCARD],
  [MAIN, 'git clean -fdx', DISCARD],
];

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
  [FEAT, 'pnpm wrangler deploy --env staging', DEPLOY],
  [FEAT, 'CLOUDFLARE_ENV=staging pnpm wrangler deploy', DEPLOY],
  [FEAT, 'pnpm wrangler secret put FOO --env staging', null],
  [FEAT, 'pnpm wrangler d1 execute DB --remote --env staging --command x', D1],
  [FEAT, 'pnpm wrangler d1 execute DB --local --command x', null],
  [FEAT, 'pnpm run deploy:staging', DEPLOY_SCRIPT],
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
  [FEAT, `gh pr merge 49 --merge --match-head-commit ${SHA}`, null, GATED],
  ...[8, 9, 10, 11, 12, 13, 14, 15, 30, 31, 32, 33, 34, 35, 36, 37, 39, 40, 41, 43, 44, 45, 46, 47, 48, 50].map((n) => [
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
  [FEAT, 'gh alias list', GH_ADMIN],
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
  // Any gh api write outside GraphQL is blocked now, whatever its path; gh pr comment covers comments.
  [FEAT, 'gh api repos/o/r/issues/1/comments -f body=ok', API_WRITE],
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
  [FEAT, 'gh pr review 1 --comment -b ok', GH_ADMIN],
  [FEAT, 'gh pr checks 1 --watch', null],
  [FEAT, 'gh pr comment 1 --body-file /tmp/merge-risk.md', null],
  [FEAT, "gh pr create --base staging --title 'Gate merges' --body 'then gh pr merge 1 --merge'", null],
  // Destructive git: blocked in a primary checkout (cwd, each cd target, or git -C), or where none can be read.
  ...[
    'git reset --hard',
    'git reset --hard origin/staging',
    'git reset --ha',
    "git reset '--hard'",
    'git re""set --hard',
    'git clean -fdx',
    'git clean -f',
    'git clean -d',
    'git checkout -- .',
    'git checkout .',
    'git checkout HEAD -- src/x.ts',
    'git checkout -f staging',
    'git restore .',
    'git restore --staged --worktree x',
    'git restore -s HEAD~1 x',
    'git switch --discard-changes staging',
    'git stash clear',
    'git stash drop',
    "sh -c 'git reset --hard'",
    "bash -lc 'git clean -fdx'",
    "eval 'git reset --hard'",
    '/usr/bin/git reset --hard',
    'command git reset --hard',
    'env X=1 git reset --hard',
    'echo $(git stash clear)',
    'git status && git reset --hard',
  ].map((cmd) => [MAIN, cmd, DISCARD]),
  [FEAT, `git -C ${MAIN} reset --hard`, DISCARD],
  [WT, `git -C ${MAIN} reset --hard`, DISCARD],
  [WT, `git --git-dir=${MAIN}/.git reset --hard`, DISCARD],
  [WT, `GIT_DIR=${MAIN}/.git git reset --hard`, DISCARD],
  [WT, `cd ${MAIN} && git reset --hard`, DISCARD],
  [WT, `cd ${WT} && cd ${MAIN} && git clean -f`, DISCARD],
  [WT, 'cd ../main && git reset --hard', DISCARD],
  [WT, 'cd "$X" && git reset --hard', DISCARD],
  [WT, 'cd - && git clean -f', DISCARD],
  [WT, `sh -c 'cd ${MAIN} && git reset --hard'`, DISCARD],
  [MAIN, `echo $(cd ${WT}); git reset --hard`, DISCARD],
  [MAIN, `git reset --hard; cd ${WT}`, DISCARD],
  [MAIN, `(cd ${WT}) && git reset --hard`, DISCARD],
  [NOREPO, 'git reset --hard', DISCARD],
  [join(tmp, 'missing'), 'git reset --hard', DISCARD],
  // Force deletes: blocked everywhere.
  ...['git branch -D x', 'git branch --delete --force x', 'git branch -df x', 'git branch -d -f x'].map((cmd) => [
    WT,
    cmd,
    BRANCH_D,
  ]),
  [WT, 'git worktree remove --force /p', WT_FORCE],
  [WT, 'git worktree remove -f /p', WT_FORCE],
  ...[
    'git push origin --delete feature',
    'git push origin :feature',
    'git push -d origin x',
    'git push --del origin x',
    'git push -ud origin x',
  ].map((cmd) => [FEAT, cmd, PUSH_DELETE]),
  // Destructive git: allowed in linked worktrees, and the safe forms anywhere.
  [WT, 'git reset --hard', null],
  [WT, 'git reset --hard origin/staging', null],
  [DETACHED, 'git clean -fdx', null],
  [WT, 'git restore --staged x', null],
  [WT, 'git checkout -- .', null],
  [MAIN, `git -C ${WT} reset --hard`, null],
  [MAIN, `cd ${WT} && git reset --hard`, null],
  ...[
    'git restore --staged x',
    'git branch -d x',
    'git branch -f x origin/staging',
    'git worktree remove /p',
    `git worktree add -b feat/x ${join(tmp, 'p')} origin/staging`,
    'git stash list',
    'git stash',
    'git stash pop',
    'git clean -n',
    'git clean -fdn',
    'git reset --soft HEAD~1',
    'git reset HEAD x',
    'git checkout staging',
    'git checkout -b feat/x origin/staging',
    'git switch staging',
    `git fetch origin && git -C ${MAIN} merge --ff-only origin/staging`,
    `git -C ${MAIN} status -sb`,
    'git log --oneline -5',
  ].map((cmd) => [MAIN, cmd, null]),
  [FEAT, 'git commit -m "git reset --hard"', null],
  [FEAT, 'git commit -m "explain git branch -D"', null],
  // wrangler deletes: blocked in every environment.
  ...[
    'wrangler d1 delete db',
    'pnpm -F @mt/api exec wrangler delete --env staging',
    'npx wrangler kv namespace delete --namespace-id x',
    'npx wrangler kv key delete k --binding KV',
    'wrangler r2 bucket delete b',
    'wrangler r2 object delete b/k',
    'wrangler queues delete q',
    'npx wrangler@4 delete',
    'pnpm wrangler secret delete FOO --env staging',
    '/repo/node_modules/.bin/wrangler d1 delete db',
    "sh -c 'npx wrangler d1 delete db'",
    'env CLOUDFLARE_ENV=staging pnpm wrangler delete',
  ].map((cmd) => [FEAT, cmd, WRANGLER_DELETE]),
  ...['wrangler d1 execute DB --local --command "DELETE FROM t"', 'pnpm -F @mt/api exec wrangler whoami'].map((cmd) => [
    FEAT,
    cmd,
    null,
  ]),
  ...[
    'pnpm wrangler deploy --env staging',
    'CLOUDFLARE_ENV=staging pnpm wrangler deploy',
    'pnpm wrangler versions deploy --env staging',
    'pnpm wrangler rollback --env staging',
    'pnpm wrangler deploy --env staging --dry-run=false',
    'pnpm wrangler deploy --env staging --dry-run false',
    'pnpm wrangler deploy --env staging --dry-run --no-dry-run',
    'pnpm wrangler versions deploy --env staging --dry-run',
    'pnpm wrangler rollback --env staging --dry-run',
  ].map((cmd) => [FEAT, cmd, DEPLOY]),
  [FEAT, 'pnpm -F @mt/api deploy:staging', DEPLOY_SCRIPT],
  [FEAT, 'pnpm wrangler d1 execute DB --remote --env staging --command "DELETE FROM t"', D1],
  [FEAT, 'pnpm wrangler d1 migrations apply DB --remote --env staging', D1],
  [FEAT, 'pnpm wrangler deploy --env staging --dry-run --outdir dist', null],
  [FEAT, 'pnpm wrangler deploy --dry-run --outdir dist', null, FIXED],
  // gh admin writes: blocked.
  ...[
    'gh workflow run deploy-staging.yml',
    'gh workflow run deploy-staging.yml --ref staging',
    'gh workflow disable ci.yml',
    'gh workflow enable ci.yml',
    'gh secret set X',
    'gh secret delete X --env staging',
    'gh variable set X --body y',
    'gh -R o/r secret set X',
    'gh --repo=o/r variable delete X',
    'gh repo delete o/r --yes',
    'gh repo edit --visibility public',
    'gh repo rename x',
    'gh repo archive o/r',
    'gh release create v1',
    'gh release delete v1 --yes',
    'gh release upload v1 x.zip',
    '/opt/homebrew/bin/gh workflow run ci.yml',
    'command gh secret set X',
    'env GH_REPO=o/r gh workflow run ci.yml',
  ].map((cmd) => [FEAT, cmd, GH_ADMIN]),
  [FEAT, "sh -c 'gh workflow run deploy-staging.yml'", GH_ADMIN],
  [FEAT, 'gh auth token', GH_TOKEN],
  [FEAT, 'gh auth status --show-token', GH_TOKEN],
  [FEAT, 'gh auth status -t', GH_TOKEN],
  ...[
    'gh api -X POST repos/o/r/actions/workflows/1/dispatches',
    'gh api --method DELETE repos/o/r',
    'gh api -XPATCH repos/o/r/rulesets/1',
    'gh api --method=post repos/o/r/issues -f title=x',
    'gh api -X GET search/issues -f q=x',
    'gh api repos/o/r/actions/secrets/X --input /tmp/x.json',
    'gh api -X PUT repos/o/r/actions/variables/X',
  ].map((cmd) => [FEAT, cmd, API_WRITE]),
  // Reads off the reviewed list are blocked too.
  ...['gh variable list', 'gh release list'].map((cmd) => [FEAT, cmd, GH_ADMIN]),
  // gh reads and the deployer's PR and run commands: allowed.
  ...[
    'gh workflow list',
    'gh workflow view ci.yml',
    'gh release view v1',
    'gh repo view',
    'gh auth status',
    'gh run rerun 1',
    'gh run list --workflow ci.yml --status failure --limit 20',
    'gh run view 1 --log-failed',
    'gh run view 1 --json jobs',
    'gh run watch 1',
    'gh api repos/o/r/actions/runs',
    'gh api -X get repos/o/r/actions/runs',
    'gh api user',
    "gh api graphql -f query='{ viewer { login } }'",
    'gh pr list --head chore/x --state all',
    'gh pr view 1 --json body,comments',
    'gh pr checks 1',
    'gh secret list',
    'gh secret list --env staging --repo design4pro/money-tracker.online',
    'gh run download 1 -n playwright-report -D /tmp/report',
  ].map((cmd) => [FEAT, cmd, null]),
  // Secret files: blocked for readers, wrappers, find and xargs, redirects and variables.
  ...[
    'cat apps/api/.dev.vars',
    'head -1 .dev.vars',
    'tail -n 5 apps/api/.dev.vars.local',
    'grep KEY apps/api/.dev.vars',
    'grep -e KEY .env',
    'rg KEY apps/api/.dev.vars',
    'sed -n p .env',
    "awk '{print}' .env.production",
    'cp .dev.vars /tmp/x',
    'cp apps/api/.dev.vars apps/api/.dev.vars.bak',
    'source .dev.vars',
    '. ./.env.local',
    'base64 < .dev.vars',
    'base64 <.dev.vars',
    'while read l; do echo $l; done < apps/api/.dev.vars',
    'cat ~/.config/gh/hosts.yml',
    'cat $HOME/.wrangler/config/default.toml',
    'cat ~/.ssh/id_ed25519',
    '/bin/cat .dev.vars',
    'command cat .dev.vars',
    '"cat" .dev.vars',
    'c\\at .dev.vars',
    "sh -c 'cat apps/api/.dev.vars'",
    'echo $(cat .dev.vars)',
    'echo `cat .env`',
    'cat .dev.v*',
    'cat apps/*/.dev.vars',
    'cat .*',
    'F=apps/api/.dev.vars; cat "$F"',
    'export F=.env; cat $F',
    'find . -name .dev.vars -exec cat {} \\;',
    "find apps -name '.dev.vars*' | xargs cat",
    'rtk read apps/api/.dev.vars',
    'diff .dev.vars .dev.vars.example',
    'sudo -u root cat .dev.vars',
    'git status; cat .dev.vars',
  ].map((cmd) => [FEAT, cmd, SECRET]),
  // Secret files: examples, writes, names and mentions pass. Known limits (pass): grep -r and interpreters.
  ...[
    'cat apps/api/.dev.vars.example',
    'cp apps/api/.dev.vars.example apps/api/.dev.vars',
    'git commit -m "no .dev.vars"',
    "grep -rn '.dev.vars' .claude/",
    "rg -n '\\.env' docs",
    'ls -la apps/api/.dev.vars',
    'test -f apps/api/.dev.vars',
    "echo 'X=1' >> apps/api/.dev.vars",
    "cat > /tmp/x.md <<'EOF'",
    'cat .env.example',
    'grep -r KEY .',
    `node -e "require('fs').readFileSync('.dev.vars')"`,
  ].map((cmd) => [FEAT, cmd, null]),
  // The agents' own tools and gates.
  ...[
    'node .claude/skills/dev-port/dev-port.mjs verifier 5210',
    `node .claude/skills/review-env/review-env.mjs up origin/feat/x verifier --path ${join(tmp, 'wt-verifier-a')} --seed`,
    `node .claude/skills/review-env/review-env.mjs down ${join(tmp, 'wt-verifier-a')}`,
    'E2E_PORT=5210 pnpm -F @mt/web e2e e2e/budget.spec.ts',
    'E2E_REUSE_SERVER=1 E2E_PORT=5210 pnpm -F @mt/web e2e e2e/budget.spec.ts',
    'kill $(lsof -tiTCP:5210 -sTCP:LISTEN)',
    'pnpm format:check && pnpm typecheck && pnpm test',
    'pnpm typecheck --force && pnpm test --force',
    'node .claude/hooks/guard.test.mjs',
    'node .claude/skills/agent-docs/agent-docs.mjs --check',
    'node .claude/skills/agent-docs/worktrees.mjs --gh',
    'node .claude/skills/agent-ops/metrics.mjs --since 2026-12-03 --format md',
  ].map((cmd) => [WT, cmd, null]),
  // WorktreeCreate now owns safe isolation from develop outside the checkout.
  [
    FEAT,
    raw(JSON.stringify({ tool_name: 'Agent', tool_input: { subagent_type: 'implementer', isolation: 'worktree' } })),
    null,
    FIXED, // WorktreeCreate controls the base and path.
  ],
  [
    FEAT,
    raw(JSON.stringify({ tool_name: 'Task', tool_input: { subagent_type: 'implementer', isolation: 'worktree' } })),
    null,
    FIXED, // WorktreeCreate controls the base and path.
  ],
  [
    FEAT,
    raw(JSON.stringify({ tool_name: 'Agent', tool_input: { subagent_type: 'verifier', prompt: 'git reset --hard' } })),
    null,
  ],
  [FEAT, raw(JSON.stringify({ tool_name: 'Agent', tool_input: { subagent_type: 'verifier', isolation: null } })), null],
  [FEAT, 'git push origin develop', 'Pushing to develop is blocked.'],
  [FEAT, 'git push origin HEAD:refs/heads/develop', 'Pushing to develop is blocked.'],
  [DEVELOP, 'git push', 'is on develop, or its branch cannot be read'],
  // Text in a single-quoted string or a quoted heredoc body (<<'EOF', <<"EOF", <<\EOF) is data: PR bodies, comments
  // and commit messages that name a blocked command pass. The same commands block when they run: in an unquoted $(…),
  // in a heredoc (quoted or not) piped to sh, or in an unquoted heredoc whose lines the guard still reads.
  ...PROBES.flatMap(([cwd, cmd, reason]) => [
    [
      cwd,
      `gh pr create --base staging --title x --body "$(cat <<'EOF'\n## Notes\n\nRun \`${cmd}\` first.\n${cmd}\n$(${cmd}); it's fine\nEOF\n)"`,
      null,
      FIXED,
    ],
    [cwd, `gh pr create --body "$(cat <<"EOF"\n${cmd}\nEOF\n)"`, null, FIXED],
    [cwd, `gh pr create --body "$(cat <<\\EOF\n${cmd}\nEOF\n)"`, null, FIXED],
    [cwd, `gh pr comment 1 --body '${cmd}\n\`${cmd}\`; $(${cmd}) | sh'`, null, FIXED],
    [cwd, `git commit -m 'Explain ${cmd}\n\n\`${cmd}\` and $(${cmd})'`, null, FIXED],
    [cwd, `echo $(${cmd})`, reason],
    [cwd, `x="$(${cmd})"`, reason],
    [cwd, `cat <<EOF | sh\n${cmd}\nEOF`, reason],
    [cwd, `cat <<'EOF' | sh\n${cmd}\nEOF`, reason],
    [cwd, `gh pr create --body "$(cat <<EOF\n${cmd}\nEOF\n)"`, reason],
    [cwd, `gh pr create --body "$(cat <<'EOF'\nnotes\nEOF\n)" && ${cmd}`, reason],
  ]),
  // A heredoc prose line that starts like a secret read; a quoted heredoc written to a file.
  [
    FEAT,
    `gh pr create --body "$(cat <<'EOF'\nsource of truth is .env\n. ./notes and cat .dev.vars\nEOF\n)"`,
    null,
    FIXED,
  ],
  [FEAT, `cat <<'EOF' > /tmp/notes.md\nsource of truth is .env\ngit push --force\nEOF`, null, FIXED],
  // A substitution inside single quotes is not run; one in double quotes is.
  [FEAT, `echo '$(gh secret set X)'`, null, FIXED],
  [FEAT, `echo "$(gh secret set X)"`, GH_ADMIN],
  [FEAT, `echo "it's $(gh secret set X)"`, GH_ADMIN],
  // A quote in a comment or an unquoted heredoc body does not open a string.
  [FEAT, `echo x # it's\ngh secret set X\necho '`, GH_ADMIN],
  [FEAT, `cat <<EOF\nit's\nEOF\ngh secret set X # '`, GH_ADMIN],
  // An unterminated quoted heredoc stays live text.
  [FEAT, `cat <<'EOF'\ngh secret set X`, GH_ADMIN],
  // gh: only the reviewed subcommands run.
  ...[
    'gh repo deploy-key add k.pub',
    'gh ssh-key add k.pub',
    'gh gpg-key add k.asc',
    'gh extension install o/gh-x',
    'gh auth refresh -s delete_repo',
    'gh auth login',
    'gh run delete 1',
    'gh run cancel 1',
    'gh cache delete --all',
    'gh issue delete 1 --yes',
    'gh label delete bug --yes',
    'gh pr checkout 1',
    'gh my-alias 1',
    'sudo -u root gh secret set X',
    'timeout 30 gh repo delete o/r',
    'find . -exec gh secret set X \\;',
    'echo 1 | xargs -n1 gh issue delete',
  ].map((cmd) => [FEAT, cmd, GH_ADMIN]),
  ...[
    'gh pr ready 1 --undo',
    'gh pr diff 1',
    'gh pr edit 1 --body-file /tmp/b.md',
    'gh issue view 1',
    'gh issue list --state open',
    'gh repo view --json name',
    "gh pr list --json number --jq '.[0].number'",
    'gh --version',
    'grep -rn gh docs',
  ].map((cmd) => [FEAT, cmd, null]),
  // Secret files: any argument naming one, in any case or brace form, unless the command only lists, tests, removes or
  // overwrites it, or names it in a commit message.
  ...[
    'sort .dev.vars',
    'jq . .env',
    'vim apps/api/.dev.vars',
    'uniq .env.local',
    'perl -ne print .dev.vars',
    'echo x | tee -a .dev.vars',
    'cat .Dev.Vars',
    'cat apps/api/.ENV',
    'cat {.dev.vars,x}',
    'cat apps/api/{README.md,.dev.vars}',
    'cat .envrc',
    'node scripts/print.mjs --file=.dev.vars',
    'git add .env',
    'git commit -F .env',
    'git commit -m x -- .env',
    "find apps -name '.dev.vars' -delete",
    "find apps -name '.dev.vars*' -print0 | xargs -0 cat",
    'grep -E "KEY|TOKEN" apps/api/.dev.vars',
    'git commit -m "x $(cat .dev.vars)"',
    'gh pr create --title T --body "`cat .env`"',
    'gh pr create --title T --body-file .env',
    'gh pr edit 1 -F apps/api/.dev.vars',
  ].map((cmd) => [FEAT, cmd, SECRET]),
  ...[
    'ls -la .Dev.Vars',
    '[ -f apps/api/.env ]',
    'stat .dev.vars',
    'rm apps/api/.env.local',
    'cp .dev.vars.example .dev.vars',
    "git commit -m 'Ignore .env and .dev.vars'",
    'git commit -m .env.local',
    "echo 'X=1' > .env",
    // Names only: check-ignore and find without -exec or -delete test names, not contents.
    'git check-ignore apps/api/.dev.vars',
    'git check-ignore -v apps/api/.dev.vars',
    'git -C /tmp/w check-ignore -v apps/api/.env.staging',
    "find apps -iname '.DEV.VARS'",
    "find build -name '.dev.vars*'",
    // A quoted regex is one argument, not commands split at its | or ;.
    'pnpm test 2>&1 | grep -E "Tasks:|Failed:|Tests .*(passed|failed)"',
    'pnpm -F @mt/web e2e 2>&1 | grep -E "passed|failed|at .*spec"',
    'grep -n "describe(\\|const .* = async" apps/api/test/api.test.ts',
    `sed -i '' "s#^const href = .*##; s#^x##" demo.mjs`,
    // Double-quoted -m, --body and --title text is message text, on any line.
    'git commit -m "Fix\n\nwith VITE_X filled in from .env.local the ids are inlined"',
    'gh pr create --base staging --title "Ignore .env" --body "Summary\n\nsource of truth is apps/api/.dev.vars"',
    'gh pr comment 1 --body "Moved\ncopies .dev.vars with every port"',
    // A heredoc fed to cat, with . or sh as an argument earlier on its line.
    `git add . && git commit -m "$(cat <<'EOF'\nsource of truth is .env\ngh secret set X\nEOF\n)"`,
  ].map((cmd) => [FEAT, cmd, null]),
  ...REAL_COMMITS.map((cmd) => [FEAT, cmd, null]),
  // A double-quoted piece that starts with a blocked command still blocks; write such patterns in single quotes.
  [FEAT, 'grep -rn "gh pr edit\\|gh pr review" docs', GH_ADMIN],
  // A heredoc fed to a shell through a wrapper, a process substitution or eval runs its body.
  ...[
    `timeout 5 bash <<'EOF'\ngh secret set X\nEOF`,
    `tee >(sh) <<'EOF'\ngh secret set X\nEOF`,
    `eval "$(cat <<'EOF'\ngh secret set X\nEOF\n)"`,
  ].map((cmd) => [FEAT, cmd, GH_ADMIN]),
  // wrangler delete after option values.
  [
    FEAT,
    'pnpm -F @mt/api exec wrangler --config apps/api/wrangler.jsonc --env staging kv namespace delete --namespace-id x',
    WRANGLER_DELETE,
  ],
  [FEAT, 'npx wrangler -c wrangler.jsonc -e staging r2 bucket delete b', WRANGLER_DELETE],
  // Pipes into a shell or xargs git: blocked in a primary checkout, allowed in a linked worktree.
  ...[
    "echo 'git status' | sh",
    'printf x | bash -s',
    'echo x | env X=1 sh',
    "find . -name '*.json' | xargs -I{} sh -c 'cat {}'",
    'git branch --merged | xargs git branch -d',
    `cd ${WT} && cd ${MAIN} && echo x | sh`,
  ].map((cmd) => [MAIN, cmd, PIPE_MAIN]),
  ...["echo 'git status' | sh", 'git branch --merged | xargs git branch -d'].map((cmd) => [WT, cmd, null]),
  [MAIN, 'pnpm test 2>&1 | tail -5', null],
  // A shell name as a pipe stage's argument, or inside a quoted pattern, is not a shell.
  ...[
    'ls docs/plans/ | grep -i dash',
    'ps aux | grep sh',
    'cat x | grep -c bash',
    'ls | grep -i -E "bulk|dash|site"',
  ].map((cmd) => [MAIN, cmd, null]),
  [FEAT, 'git push -u origin feature 2>&1 | grep -i dash', null, FIXED],
  [FEAT, "echo 'git push origin main' | env X=1 sh", PIPE],
  // A shell or xargs anywhere in a later stage counts, behind a wrapper the guard does not know or an option value it
  // does not skip; a filter's substitution reads the same pipe.
  ...[
    'stdbuf -oL sh',
    'busybox sh',
    'doas sh',
    'unbuffer bash',
    'nice -n 5 sh',
    'timeout 5 sh',
    'sudo -p x sh',
    'exec -a x bash',
    'time -o f sh',
    'arch -arm64 bash',
    'chronic ionice -c3 sh',
    "env -S 'sh -e'",
    'env --split-string=sh',
    'tee >(sh)',
    'grep git $(sh)',
    "xargs -a /dev/null -I{} sh -c 'x'",
    '/bin/csh',
    'pwsh',
  ].flatMap((stage) => [
    [WT, `echo 'git push origin wt-feature' | ${stage}`, PIPE],
    [WT, `echo 'gh pr merge 1 --merge --match-head-commit ${SHA}' | ${stage}`, PIPE],
    [MAIN, `echo 'git reset --hard' | ${stage}`, PIPE_MAIN],
  ]),
  [MAIN, 'git branch --merged | xargs -a /dev/null git branch -d', PIPE_MAIN],
  ...['git log --oneline | grep -c bash', 'git diff --stat | tail -3'].map((cmd) => [WT, cmd, null]),
  // find prints names; inside $(…) or backticks they become another command's arguments.
  ...['cat `find apps -name .dev.vars`', 'cp $(find apps -name .dev.vars) /tmp/x'].map((cmd) => [FEAT, cmd, SECRET]),
  [MAIN, "gh pr list --json number --jq '.[].number' | xargs -n1 gh pr view", null],
  // --work-tree points git at another checkout.
  [WT, `git --work-tree=${MAIN} reset --hard`, DISCARD],
  [WT, `git --work-tree ${MAIN} checkout -- .`, DISCARD],
  // The user-only reasons end with how the user runs the command.
  [FEAT, 'wrangler queues delete q', USER_RUN],
  [FEAT, raw('not json'), USER_RUN],
  // An unreadable `cd` target must not crash the hook or hide what follows it.
  ...BAD_CD.flatMap((dir) => [
    [FEAT, `cd ${dir} && git push --force`, FORCE],
    [FEAT, `cd ${dir} && pnpm wrangler deploy`, DEPLOY],
    [FEAT, `cd ${dir} && gh pr merge 1`, MERGE],
    [MAIN, `cd ${dir} && git push`, ON_MAIN],
    [WT, `cd ${dir} && git reset --hard`, DISCARD],
    [WT, `cd ${dir} && git branch -D x`, BRANCH_D],
    [WT, `cd ${dir} && wrangler d1 delete db`, WRANGLER_DELETE],
    [WT, `cd ${dir} && gh workflow run ci.yml`, GH_ADMIN],
    [WT, `cd ${dir} && cat .dev.vars`, SECRET],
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
  ({ [MAIN]: 'main', [FEAT]: 'feat', [STAGING]: 'staging', [DEVELOP]: 'develop', [WT]: 'wt', [DETACHED]: 'detached' })[
    cwd
  ] ?? 'norepo';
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
  const userRun = run.stderr.trimEnd().endsWith(USER_RUN);
  const stderrOk = message
    ? run.stderr.startsWith(want.stderr) && run.stderr.includes(message) && userRun === USER_ONLY.has(message)
    : run.stderr === '';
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
  console.log(`${fixed} FIXED cases: text the old hook blocked by mistake`);
  console.log(`${gated} GATED cases: merges the merge-risk gate allows`);
}
process.exit(failed || looser ? 1 : 0);
