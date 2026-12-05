---
name: dev-port
description: Your own local port for the money-tracker web app. Use before starting `pnpm -F @mt/web dev`, running `pnpm -F @mt/web e2e` or `pnpm -F @mt/site e2e`, or pointing a browser tool at the app, so parallel agents never share or test each other's server.
---

# Local dev and e2e port

Several agents and sessions run the app at once. Each one runs a server it started itself, on its own port.

1. Get a port: `node .claude/skills/dev-port/dev-port.mjs <role> [port]` from your worktree root, adding the lead's port when the brief gives one. It prints that port if nothing answers on it, else a free port from your role's range (designer 5180, ui-critic 5190, tester 5200, verifier 5210, anything else 5220), and adds `http://localhost:<port>` to `TRUSTED_ORIGINS` in this worktree's `apps/api/.dev.vars`, which it copies from `.dev.vars.example` when missing. Never reuse a server you did not start, even on your assigned port: it may run another agent's code. Shell variables do not survive between Bash calls, so note the number.
2. Use it, with the literal number:
   - App: `pnpm -F @mt/web dev --port <port> --strictPort`, then open `http://localhost:<port>`.
   - e2e, whole suite: `E2E_PORT=<port> pnpm -F @mt/web e2e`. Specific specs: `E2E_PORT=<port> pnpm -F @mt/web e2e e2e/<name>.spec.ts [e2e/<other>.spec.ts]`, as file paths. Site suite: `E2E_PORT=<port> pnpm -F @mt/site e2e e2e/<name>.spec.ts`. Three ways this goes wrong:
     - `--` before the paths: Playwright ignores the filter and runs everything.
     - Bare words (`budget`): Playwright matches them against the absolute path, so a worktree name can match every spec.
     - Outside CI (`CI` unset, empty, `0` or `false`), both suites refuse to start when `E2E_PORT` is unset, empty, invalid, 5173 or 4321 (the owner's ports), or when it runs from the main checkout (override: `E2E_ALLOW_MAIN_CHECKOUT=1`). A web run also needs the port in `TRUSTED_ORIGINS`, which step 1 adds.

     Outside CI, a port that already answers fails the run: Playwright says it is "already used" and suggests `reuseExistingServer: true`. Another server holds the port; leave the config alone. To run e2e against a server you started yourself (your dev server or `review-env up`), prefix `E2E_REUSE_SERVER=1`; never against one you did not start. Otherwise use the port step 1 just printed, on which nothing answered.
3. Before you finish, stop every server you started: `kill $(lsof -tiTCP:<port> -sTCP:LISTEN)` for your own port, or `review-env.mjs down`. A server left running is what the next agent reuses by mistake.

Ports 5173 (web) and 4321 (site) belong to the owner's own sessions; leave them alone.

## Local state

- Local D1 lives in your worktree at `apps/web/.wrangler/state`. Every server started from the same worktree shares it, so use your own throwaway accounts and leave the folder in place. A server from another worktree runs that worktree's code against that worktree's data.
- `apps/api/.dev.vars` is git-ignored and local only. Leave it out of every commit.
- With email or OAuth secrets in `.dev.vars`, the `auth.spec.ts` case "without email or OAuth secrets" fails. The copy from `.dev.vars.example` has none.
- "Cannot find module" or "Failed to resolve import" for a package that is in `pnpm-lock.yaml` means a stale local `node_modules`, not a code bug: run `pnpm install --frozen-lockfile --force` and re-run before reporting.
