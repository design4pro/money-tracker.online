---
name: dev-port
description: Your own local port for the money-tracker web app. Use before starting `pnpm -F @mt/web dev`, running `pnpm -F @mt/web e2e`, or pointing a browser tool at the app, so parallel agents never share or test each other's server.
---

# Local dev and e2e port

Several agents and sessions run the app at once. Each one runs a server it started itself, on its own port.

1. Get a port: `node .claude/skills/dev-port/dev-port.mjs <role>` from your worktree root. It prints a free port from your role's range (designer 5180, ui-critic 5190, tester 5200, verifier 5210, anything else 5220) and adds `http://localhost:<port>` to `TRUSTED_ORIGINS` in this worktree's `apps/api/.dev.vars`, which it copies from `.dev.vars.example` when missing. Shell variables do not survive between Bash calls, so note the number.
2. Use it, with the literal number:
   - App: `pnpm -F @mt/web dev --port <port> --strictPort`, then open `http://localhost:<port>`.
   - e2e: `E2E_PORT=<port> pnpm -F @mt/web e2e`. Playwright reuses whatever server already answers on that port, so use a port fresh from step 1 or one where your own dev server runs.
3. Stop the servers you started when you are done.

Port 5173 belongs to the owner's own session; leave it alone.

## Local state

- Local D1 lives in your worktree at `apps/web/.wrangler/state`. Every server started from the same worktree shares it, so use your own throwaway accounts and leave the folder in place. A server from another worktree runs that worktree's code against that worktree's data.
- `apps/api/.dev.vars` is git-ignored and local only. Leave it out of every commit.
- With email or OAuth secrets in `.dev.vars`, the `auth.spec.ts` case "without email or OAuth secrets" fails. The copy from `.dev.vars.example` has none.
