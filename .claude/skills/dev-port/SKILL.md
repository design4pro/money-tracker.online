---
name: dev-port
description: Your own local port for the money-tracker web app. Use before starting `pnpm -F @mt/web dev`, running `pnpm -F @mt/web e2e`, or pointing a browser tool at the app, so parallel agents never share or test each other's server.
---

# Local dev and e2e port

Several agents and sessions run the app at once. Each one runs a server it started itself, on its own port.

1. Get a port: `node .claude/skills/dev-port/dev-port.mjs <role> [port]` from your worktree root, adding the lead's port when the brief gives one. It prints that port if nothing answers on it, else a free port from your role's range (designer 5180, ui-critic 5190, tester 5200, verifier 5210, anything else 5220), and adds `http://localhost:<port>` to `TRUSTED_ORIGINS` in this worktree's `apps/api/.dev.vars`, which it copies from `.dev.vars.example` when missing. Never reuse a server you did not start, even on your assigned port: it may run another agent's code. Shell variables do not survive between Bash calls, so note the number.
2. Use it, with the literal number:
   - App: `pnpm -F @mt/web dev --port <port> --strictPort`, then open `http://localhost:<port>`.
   - e2e, whole suite: `E2E_PORT=<port> pnpm -F @mt/web e2e`. Specific specs: `E2E_PORT=<port> pnpm -F @mt/web e2e e2e/<name>.spec.ts [e2e/<other>.spec.ts]`, as file paths. Three ways this goes wrong:
     - `--` before the paths: Playwright ignores the filter and runs everything.
     - Bare words (`budget`): Playwright matches them against the absolute path, so a worktree name can match every spec.
     - No `E2E_PORT`: Playwright uses 5173, the owner's port.

     Playwright reuses whatever server already answers on the port, and no hook checks this. So use the port step 1 just printed (nothing answered on it) or the one your own dev server runs on.
3. Before you finish, stop every server you started: `kill $(lsof -tiTCP:<port> -sTCP:LISTEN)` for your own port, or `review-env.mjs down`. A server left running is what the next agent reuses by mistake.

Port 5173 belongs to the owner's own session; leave it alone.

## Local state

- Local D1 lives in your worktree at `apps/web/.wrangler/state`. Every server started from the same worktree shares it, so use your own throwaway accounts and leave the folder in place. A server from another worktree runs that worktree's code against that worktree's data.
- `apps/api/.dev.vars` is git-ignored and local only. Leave it out of every commit.
- With email or OAuth secrets in `.dev.vars`, the `auth.spec.ts` case "without email or OAuth secrets" fails. The copy from `.dev.vars.example` has none.
