---
name: dev-port
description: Free local port per worktree for the web dev server and e2e. Use before `pnpm -F @mt/web dev` (the e2e scripts call it themselves), so parallel worktrees never share a server.
---

# Local dev and e2e port

1. From your worktree root: `pnpm -s dev:port <role>` (`designer`, `reviewer`, `implementer`). It prints a free port and adds `http://localhost:<port>` to `TRUSTED_ORIGINS` in the worktree's `apps/api/.dev.vars` (copied from `.dev.vars.example` when missing). Note the number; shell variables do not survive between Bash calls.
2. Use it:
   - App: `pnpm -F @mt/web dev --port <port> --strictPort`
   - e2e needs no port from you: `pnpm e2e:web [spec...]` and `pnpm e2e:site [spec...]` take one with this script (`E2E_ROLE` picks the range, `E2E_PORT` asks for a port) and pass Playwright options such as `--workers=2` on. `pnpm e2e:web:burn-in <spec...>` repeats each spec 5 times without retries, as CI does.
3. Stop the servers you started when done: `kill $(lsof -tiTCP:<port> -sTCP:LISTEN)`.

Ports 5173 (web) and 4321 (site) are kept free for a developer's own sessions. Local D1 state lives in the worktree (`apps/web/.wrangler/state`); `apps/api/.dev.vars` is git-ignored, never commit it. "Cannot find module" usually means a stale `node_modules`: run `pnpm install --frozen-lockfile --force`.
