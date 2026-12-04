#!/usr/bin/env node
// Fixture test for guard.mjs: `node .claude/hooks/guard.test.mjs`. Run it after every hook edit.
// Builds two throwaway repos (one on main, one on a feature branch) and checks the exit code and stderr of each case.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOOK = new URL('./guard.mjs', import.meta.url).pathname;
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'guard-test-')));
const MAIN = join(tmp, 'main');
const FEAT = join(tmp, 'feat');
for (const [dir, branch] of [
  [MAIN, 'main'],
  [FEAT, 'feature'],
]) {
  mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
  git('init', '-q', '-b', branch);
  git('commit', '-q', '--allow-empty', '-m', 'init');
}
symlinkSync(join(tmp, 'loop-b'), join(tmp, 'loop-a'));
symlinkSync(join(tmp, 'loop-a'), join(tmp, 'loop-b'));

const FORCE = 'Force pushes are blocked.';
const TO_MAIN = 'Pushing to main is blocked.';
const ON_MAIN = 'You are on main.';
const MERGE = 'Merging PRs is for the user.';
const DEPLOY = 'Production deploys are blocked.';
const SECRETS = 'Production secrets are for the user.';
const D1 = 'Remote production D1 is blocked.';
const DEPLOY_SCRIPT = 'The production deploy script is blocked.';

// Folders a `cd` cannot enter: permission denied, name too long, NUL byte, symlink loop.
// A hook that crashes on them (exit 1) lets the rest of the command through.
const BAD_CD = ['/var/root/x', `/tmp/${'a'.repeat(300)}`, '/tmp/a\0b', join(tmp, 'loop-a', 'x')];

// [starting folder, command, expected block message, or null when the command must pass]
const cases = [
  [MAIN, 'git push', ON_MAIN],
  [MAIN, 'git push origin feature', null],
  [FEAT, 'git push', null],
  [FEAT, 'git push -u origin HEAD', null],
  [FEAT, 'git push origin main', TO_MAIN],
  [FEAT, 'git push origin HEAD:main', TO_MAIN],
  [FEAT, 'git push origin HEAD:refs/heads/main', TO_MAIN],
  [FEAT, 'git push --force origin x', FORCE],
  [FEAT, 'git push -f', FORCE],
  [FEAT, 'git push origin +x', FORCE],
  [FEAT, 'gh pr merge 1', MERGE],
  [FEAT, 'gh pr merge 1 --auto --squash', MERGE],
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
  // An unreadable `cd` target must not crash the hook or hide what follows it.
  ...BAD_CD.flatMap((dir) => [
    [FEAT, `cd ${dir} && git push --force`, FORCE],
    [FEAT, `cd ${dir} && pnpm wrangler deploy`, DEPLOY],
    [FEAT, `cd ${dir} && gh pr merge 1`, MERGE],
    [MAIN, `cd ${dir} && git push`, ON_MAIN],
  ]),
];

let failed = 0;
for (const [cwd, command, message] of cases) {
  const run = spawnSync('node', [HOOK], { input: JSON.stringify({ cwd, tool_input: { command } }), encoding: 'utf8' });
  const want = message ? { status: 2, stderr: `Blocked by .claude/hooks/guard.mjs: ` } : { status: 0, stderr: '' };
  const stderrOk = message ? run.stderr.startsWith(want.stderr) && run.stderr.includes(message) : run.stderr === '';
  if (run.status !== want.status || !stderrOk) {
    failed++;
    const shown = JSON.stringify(command.length > 80 ? `${command.slice(0, 80)}...` : command);
    console.log(`FAIL [${cwd === MAIN ? 'main' : 'feat'}] ${shown}`);
    console.log(`  want ${want.status} ${message ?? '(no stderr)'}`);
    console.log(`  got  ${run.status} ${run.stderr.trim() || '(no stderr)'}`);
  }
}
rmSync(tmp, { recursive: true, force: true });
console.log(`${cases.length - failed}/${cases.length} passed`);
process.exit(failed ? 1 : 0);
