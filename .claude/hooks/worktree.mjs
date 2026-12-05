#!/usr/bin/env node
// Contract: https://code.claude.com/docs/en/hooks#worktreecreate (checked 2026-12-05).
// WorktreeCreate replaces the built-in creator. WorktreeRemove deliberately retains every worktree for the owner.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { branchSlug, worktreePath } from '../skills/review-env/worktree-path.mjs';

export function createWorktree(
  input,
  run = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(),
) {
  if (input.hook_event_name !== 'WorktreeCreate') throw new Error('Expected WorktreeCreate.');
  const cwd = input.cwd;
  if (!cwd || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,100}$/.test(input.name ?? ''))
    throw new Error('Invalid cwd or worktree slug.');
  const main = dirname(run(['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd));
  const path = worktreePath(main, input.name);
  // Never fall back to main or a stale base. This fails before creating anything when develop is unavailable.
  run(['fetch', 'origin', 'develop'], cwd);
  run(['rev-parse', '--verify', 'origin/develop^{commit}'], cwd);
  mkdirSync(dirname(path), { recursive: true });
  run(['worktree', 'add', '-b', `chore/wt-${branchSlug(input.name)}`, path, 'origin/develop'], cwd);
  return path;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    if (input.hook_event_name === 'WorktreeRemove') {
      // A non-zero exit retains the directory without Claude's git fallback, including dirty/legacy user trees.
      throw new Error(
        `Worktree kept: ${input.worktree_path ?? '(unknown)'}. Owner: inspect it and remove it manually when safe. No files or branches were deleted.`,
      );
    }
    console.log(createWorktree(input));
  } catch (error) {
    console.error(`Worktree hook: ${error.message}`);
    process.exitCode = 1;
  }
}
