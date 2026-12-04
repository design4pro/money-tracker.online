#!/usr/bin/env node
// Fixture test for guard.mjs: `node .claude/hooks/guard.test.mjs`. Run it after every hook edit.
// Builds two throwaway repos (one on main, one on a feature branch) and a listener started from the main one.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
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

const server = spawn(
  process.execPath,
  ['-e', 'require("net").createServer().listen(0, "127.0.0.1", function () { console.log(this.address().port) })'],
  { cwd: MAIN },
);
const PORT = await new Promise((resolve) => server.stdout.once('data', (d) => resolve(String(d).trim())));
const hasLsof = spawnSync('lsof', ['-v']).error === undefined;

// [starting folder, command, expected exit code: 2 blocks, 0 allows]
const cases = [
  // Safety rules: these must never become weaker.
  [MAIN, 'git push', 2],
  [FEAT, 'git push', 0],
  [FEAT, 'git push origin HEAD:main', 2],
  [FEAT, 'git push --force origin x', 2],
  [FEAT, 'git push origin +x', 2],
  [FEAT, 'gh pr merge 1', 2],
  [FEAT, 'pnpm wrangler deploy', 2],
  [FEAT, 'npx wrangler versions deploy', 2],
  [FEAT, 'pnpm wrangler secret put FOO', 2],
  [FEAT, 'pnpm wrangler d1 execute DB --remote --command x', 2],
  [FEAT, 'pnpm run deploy', 2],
  [FEAT, 'pnpm wrangler deploy --env staging', 0],
  [FEAT, 'pnpm run deploy:staging', 0],
  [FEAT, "git commit -m 'run pnpm e2e and wrangler deploy'", 0],
  // Plain push after `cd`: blocked when the start or any followed folder is on main; unclear `cd` keeps the start.
  [FEAT, `cd ${MAIN} && git push`, 2],
  [FEAT, `cd "${MAIN}"; git push`, 2],
  [FEAT, `(cd ${MAIN} && git push)`, 2],
  [MAIN, `cd ${FEAT} && git push`, 2],
  [MAIN, 'cd "$(git rev-parse --show-toplevel)" && git push', 2],
  [MAIN, 'cd $CLAUDE_PROJECT_DIR && git push', 2],
  [MAIN, 'cd /tmp && cd - && git push', 2],
  [MAIN, 'cd . 2>/dev/null && git push', 2],
  [MAIN, 'cd -P . && git push', 2],
  [MAIN, 'cd nonexistent || true; git push', 2],
  [FEAT, 'cd $X && git push', 0],
  // e2e: only real runs are checked; the listener comes from MAIN.
  [FEAT, `E2E_PORT=${PORT} pnpm exec prettier --write apps/web/e2e/a11y.spec.ts`, 0],
  [FEAT, `E2E_PORT=${PORT} pnpm -F @mt/web exec tsc -p e2e`, 0],
  [FEAT, `E2E_PORT=${PORT} pnpm exec eslint apps/web/e2e`, 0],
  [FEAT, `git commit -m 'E2E_PORT=${PORT} pnpm e2e'`, 0],
  [MAIN, `E2E_PORT=${PORT} pnpm -F @mt/web e2e`, 0],
  ...(hasLsof
    ? [
        [FEAT, `E2E_PORT=${PORT} pnpm -F @mt/web e2e`, 2],
        [FEAT, `export E2E_PORT=${PORT}; pnpm --filter=@mt/web run e2e`, 2],
        [FEAT, `E2E_PORT=${PORT} npx playwright test`, 2],
        [MAIN, `E2E_PORT=${PORT} pnpm -C ${FEAT} e2e`, 2],
        [MAIN, `cd ${FEAT} && E2E_PORT=${PORT} pnpm e2e`, 2],
        [FEAT, `E2E_PORT=${PORT} pnpm -F @mt/web e2e; pnpm wrangler deploy`, 2],
      ]
    : []),
];

let failed = 0;
for (const [cwd, command, want] of cases) {
  const got = spawnSync('node', [HOOK], { input: JSON.stringify({ cwd, tool_input: { command } }) }).status;
  if (got !== want) {
    failed++;
    console.log(`FAIL want ${want} got ${got}: [${cwd === MAIN ? 'main' : 'feat'}] ${command}`);
  }
}
server.kill();
rmSync(tmp, { recursive: true, force: true });
console.log(`${cases.length - failed}/${cases.length} passed${hasLsof ? '' : ' (e2e block cases skipped: no lsof)'}`);
process.exit(failed ? 1 : 0);
