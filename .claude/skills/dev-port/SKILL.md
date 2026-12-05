---
name: dev-port
description: Free local port per worktree for the web dev server and e2e. Use before `pnpm -F @mt/web dev`, `pnpm -F @mt/web e2e` or `pnpm -F @mt/site e2e`, so parallel worktrees never share a server.
---

# Local dev and e2e port

1. From your worktree root: `node .claude/skills/dev-port/dev-port.mjs <role>` (`designer`, `reviewer`, `implementer`). It prints a free port and adds `http://localhost:<port>` to `TRUSTED_ORIGINS` in the worktree's `apps/api/.dev.vars` (copied from `.dev.vars.example` when missing). Note the number; shell variables do not survive between Bash calls.
2. Use it:
   - App: `pnpm -F @mt/web dev --port <port> --strictPort`
   - e2e, all specs: `E2E_PORT=<port> pnpm -F @mt/web e2e` (site: `pnpm -F @mt/site e2e`)
   - e2e, some specs: `E2E_PORT=<port> pnpm -F @mt/web e2e e2e/<name>.spec.ts` (file paths, no `--`)
3. Stop the servers you started when done: `kill $(lsof -tiTCP:<port> -sTCP:LISTEN)`.

Ports 5173 (web) and 4321 (site) are kept free for a developer's own sessions. Local D1 state lives in the worktree (`apps/web/.wrangler/state`); `apps/api/.dev.vars` is git-ignored, never commit it. "Cannot find module" usually means a stale `node_modules`: run `pnpm install --frozen-lockfile --force`.
