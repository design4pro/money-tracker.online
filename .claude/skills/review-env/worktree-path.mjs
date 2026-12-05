import { createHash } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** Stable, collision-resistant direct-child name, including for refs containing slashes. */
export function branchSlug(name) {
  if (typeof name !== 'string' || !name.trim()) throw new Error('A non-empty worktree name is required.');
  const readable = name
    .replace(/^origin\//, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70);
  if (!readable) throw new Error('The worktree name must contain a letter, number or underscore.');
  return `${readable}-${createHash('sha256').update(name).digest('hex').slice(0, 8)}`;
}

export const worktreeRoot = (main) => join(dirname(resolve(main)), 'money-tracker.online.worktrees');
export function assertWorktreePath(main, target) {
  const root = worktreeRoot(main);
  const path = resolve(target);
  if (dirname(path) !== root || path === resolve(main)) {
    throw new Error(`Worktrees must be direct children of ${root}; use a new sibling path, never an in-repo path.`);
  }
  for (const p of [root, path]) {
    if (existsSync(p) && realpathSync(p) !== p) throw new Error(`Refusing symlinked worktree path: ${p}`);
  }
  return path;
}
export const worktreePath = (main, name) => assertWorktreePath(main, join(worktreeRoot(main), branchSlug(name)));
