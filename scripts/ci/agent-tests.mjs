// One offline entry point shared by root pnpm test and the install-free CI agents job.
import { spawnSync } from 'node:child_process';
for (const args of [
  ['.claude/hooks/guard.test.mjs'],
  ['.claude/skills/agent-docs/agent-docs.mjs', '--check'],
  [
    '--test',
    '.claude/skills/**/*.test.mjs',
    'docs/agents/sdlc-state.test.mjs',
    'scripts/ci/production-resources.test.mjs',
  ],
]) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
