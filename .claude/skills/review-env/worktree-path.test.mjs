import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { test } from 'node:test';

import { createWorktree } from '../../hooks/worktree.mjs';
import { worktreePath, assertWorktreePath, branchSlug } from './worktree-path.mjs';

test('paths are stable sibling children; collisions, traversal and symlinks cannot escape', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mt-path-'));
  const main = join(dir, 'money-tracker.online');
  mkdirSync(main);
  try {
    const target = worktreePath(main, 'feat/a');
    assert.equal(dirname(target), join(dir, 'money-tracker.online.worktrees'));
    assert.equal(worktreePath(main, 'feat/a'), target);
    assert.notEqual(branchSlug('feat/a'), branchSlug('feat-a'));
    assert.equal(dirname(worktreePath(main, '../../escape')), dirname(target));
    assert.throws(() => assertWorktreePath(main, join(main, '.claude/worktrees/x')));
    assert.throws(() => assertWorktreePath(main, main));
    symlinkSync(main, dirname(target));
    assert.throws(() => worktreePath(main, 'new'), /symlink/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Claude create pins develop, prints an absolute external path, and never deletes on remove', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mt-hook-'));
  const main = join(dir, 'money-tracker.online');
  mkdirSync(main);
  const calls = [];
  try {
    const target = createWorktree({ hook_event_name: 'WorktreeCreate', cwd: main, name: 'feature-auth' }, (args) => {
      calls.push(args);
      return args[0] === 'rev-parse' && args[1] !== '--verify' ? join(main, '.git') : 'a'.repeat(40);
    });
    assert.equal(calls.at(-1).at(-1), 'origin/develop');
    assert.deepEqual(calls[1], ['fetch', 'origin', 'develop']);
    assert.equal(dirname(target), join(dir, 'money-tracker.online.worktrees'));
    assert.throws(() => createWorktree({ hook_event_name: 'WorktreeCreate', cwd: main, name: '../escape' }), /Invalid/);
    mkdirSync(target);
    const result = spawnSync(process.execPath, [new URL('../../hooks/worktree.mjs', import.meta.url).pathname], {
      input: JSON.stringify({ hook_event_name: 'WorktreeRemove', worktree_path: target }),
      encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /No files or branches were deleted/);
    assert.ok(existsSync(target));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
