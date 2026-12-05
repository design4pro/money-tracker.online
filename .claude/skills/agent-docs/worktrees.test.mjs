// Fixture test for worktrees.mjs: `node --test '.claude/skills/agent-docs/*.test.mjs'`.
// Builds a throwaway repo with one worktree of each kind, runs the lister from its main checkout, and checks the
// classification, the printed commands, and that the worktrees and branches are the same afterwards.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./worktrees.mjs', import.meta.url));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'worktrees-test-')));
const MAIN = join(tmp, 'main');
const wt = (name) => join(tmp, name);
const git = (...args) =>
  execFileSync('git', ['-C', MAIN, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' });
const state = () => git('worktree', 'list', '--porcelain') + git('for-each-ref', 'refs/heads');
const lister = (opts = {}, ...args) =>
  execFileSync(process.execPath, [SCRIPT, '--base', 'develop', ...args], { cwd: MAIN, encoding: 'utf8', ...opts });

let server;
let port;

/** A free port in the lister's range, so the test server shows up in its Servers section. */
async function freePort() {
  for (let p = 5229; p >= 5180; p--) {
    const free = await new Promise((done) => {
      const probe = createServer().once('error', () => done(false));
      probe.listen(p, '127.0.0.1', () => probe.close(() => done(true)));
    });
    if (free) return p;
  }
  return null;
}

before(async () => {
  mkdirSync(MAIN);
  git('init', '-q', '-b', 'develop');
  writeFileSync(join(MAIN, '.gitignore'), '.design-review/\n');
  git('add', '.gitignore');
  git('commit', '-q', '-m', 'init');
  // Branches merged into develop, one each for a clean, a dirty and a spaced worktree.
  for (const branch of ['merged-clean', 'merged-dirty', 'merged space']) {
    const name = branch.replace(' ', '-');
    git('branch', name);
    git('worktree', 'add', '-q', wt(branch), name);
    execFileSync('git', [
      '-C',
      wt(branch),
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      name,
    ]);
    git('merge', '-q', '--no-ff', '-m', `merge ${name}`, name);
  }
  writeFileSync(join(wt('merged-dirty'), 'notes.txt'), 'uncommitted\n');
  git('worktree', 'add', '-q', '-b', 'open', wt('open'));
  execFileSync('git', [
    '-C',
    wt('open'),
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@t',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'open',
  ]);
  // A fresh branch with no commits of its own, then the base moves on: its tip is now an ancestor of the base.
  git('worktree', 'add', '-q', '-b', 'fresh', wt('fresh'));
  git('commit', '-q', '--allow-empty', '-m', 'base moves on');
  git('worktree', 'add', '-q', '--detach', wt('detached'));
  git('worktree', 'add', '-q', '-b', 'locked', wt('locked'), 'merged-clean');
  git('worktree', 'lock', wt('locked'));
  git('worktree', 'add', '-q', '--detach', wt('review'));
  mkdirSync(join(wt('review'), '.design-review/env'), { recursive: true });
  writeFileSync(
    join(wt('review'), '.design-review/env/owner.json'),
    JSON.stringify({ createdBy: 'review-env', role: 'verifier' }),
  );
  git('worktree', 'add', '-q', '-b', 'gone', wt('gone'), 'merged-clean');
  rmSync(wt('gone'), { recursive: true });
  // A branch whose name starts with `-`, which git refuses to create by name.
  git('update-ref', 'refs/heads/-dash', git('rev-parse', 'merged-clean').trim());
  git('worktree', 'add', '-q', '--detach', wt('dash'));
  execFileSync('git', ['-C', wt('dash'), 'symbolic-ref', 'HEAD', 'refs/heads/-dash']);

  port = await freePort();
  if (port) {
    server = spawn('node', ['-e', `require('node:net').createServer().listen(${port}, '127.0.0.1')`], {
      cwd: wt('merged-clean'),
      stdio: 'ignore',
    });
    await new Promise((done) => setTimeout(done, 500));
  }
});

after(() => {
  server?.kill();
  rmSync(tmp, { recursive: true, force: true });
});

test('classifies each worktree and prints commands without running them', () => {
  const before = state();
  const out = lister();
  assert.equal(state(), before, 'worktree list and branches are unchanged');

  assert.match(out, /^Worktrees \(10;/m, 'every worktree except the main checkout');
  assert.doesNotMatch(out, new RegExp(`^${MAIN}  `, 'm'));
  const commands = out.slice(out.indexOf('Commands for the user'));
  assert.match(commands, new RegExp(`^git worktree remove ${wt('merged-clean')}$`, 'm'));
  assert.match(commands, /^git branch -d -- merged-clean$/m);
  assert.match(
    commands,
    new RegExp(`^git worktree remove '${wt('merged space')}'$`, 'm'),
    'a path with a space is quoted',
  );
  assert.match(commands, /^git branch -d -- -dash$/m, 'a branch starting with - comes after --');
  assert.match(commands, new RegExp(`^keep — ${wt('merged-dirty')} — 1 uncommitted path$`, 'm'));
  assert.match(commands, new RegExp(`^keep — ${wt('open')} — branch not merged$`, 'm'));
  assert.match(commands, new RegExp(`^keep — ${wt('fresh')} — fresh, no commits of its own on develop$`, 'm'));
  assert.match(out, new RegExp(`^${wt('fresh')}  fresh, legacy location, fresh, dirty 0,`, 'm'));
  assert.match(commands, new RegExp(`^keep — ${wt('detached')} — detached$`, 'm'));
  assert.match(commands, new RegExp(`^keep — ${wt('locked')} — locked$`, 'm'));
  assert.match(commands, new RegExp(`^node .claude/skills/review-env/review-env.mjs down ${wt('review')}$`, 'm'));
  assert.match(commands, /^git worktree prune$/m, 'a worktree whose directory is gone');
  assert.match(
    out,
    new RegExp(`^${wt('review')}  detached, legacy location, dirty 0, review-env verifier, last commit `, 'm'),
  );
  assert.doesNotMatch(commands, /git (branch -d --|worktree remove) .*(open|fresh|locked|merged-dirty)$/m);
});

test('lists a server on an agent port and suggests killing it when its worktree is removable', (t) => {
  const out = lister();
  if (out.includes('servers: not checked')) return t.skip('no lsof on this machine');
  if (!port) return t.skip('no free port in 5180-5229');
  const line = out.split('\n').find((l) => l.startsWith(`port ${port} `));
  assert.ok(line, `server on ${port} listed`);
  assert.match(line, new RegExp(`cwd ${wt('merged-clean')}$`));
  assert.match(out, new RegExp(`^kill ${server.pid}$`, 'm'));
});

test('runs from a linked worktree and leaves that worktree out', () => {
  const out = lister({ cwd: wt('open') });
  assert.match(out, /^Worktrees \(9;/m);
  assert.doesNotMatch(out, new RegExp(`^${wt('open')}  `, 'm'));
});

test('without gh or lsof on PATH, --gh reports the PR state as unknown and servers as not checked', () => {
  const bin = join(tmp, 'bin');
  mkdirSync(bin, { recursive: true });
  symlinkSync(execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim(), join(bin, 'git'));
  const out = lister({ env: { ...process.env, PATH: bin } }, '--gh');
  assert.match(out, new RegExp(`^${wt('open')}  open, legacy location, open, PR unknown`, 'm'));
  assert.match(out, /^servers: not checked \(no lsof\)$/m);
});

test('--gh: a merged PR at the tip counts as merged, an open PR keeps a merged branch', () => {
  const bin = join(tmp, 'fake-gh');
  mkdirSync(bin, { recursive: true });
  const freshSha = git('rev-parse', 'fresh').trim();
  writeFileSync(
    join(bin, 'gh'),
    `#!/bin/sh
case "$*" in
  *--head=fresh\\ *) echo '[{"number":7,"state":"MERGED","headRefOid":"${freshSha}"}]' ;;
  *--head=merged-clean\\ *) echo '[{"number":8,"state":"OPEN","headRefOid":"x"}]' ;;
  *) echo '[]' ;;
esac
`,
  );
  chmodSync(join(bin, 'gh'), 0o755);
  const out = lister({ env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } }, '--gh');
  const commands = out.slice(out.indexOf('Commands for the user'));
  assert.match(out, new RegExp(`^${wt('fresh')}  fresh, legacy location, merged, PR #7 MERGED,`, 'm'));
  assert.match(commands, new RegExp(`^git worktree remove ${wt('fresh')}$`, 'm'));
  assert.match(commands, new RegExp(`^keep — ${wt('merged-clean')} — PR open$`, 'm'));
});
