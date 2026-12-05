---
name: review-env
description: One command that gives a reviewer or designer a running copy of a branch with realistic data. It makes a detached worktree, copies `.dev.vars`, installs, picks your port, starts the dev server and seeds a throwaway user. Use it instead of building the environment by hand or writing your own seed script.
---

# Review environment

From any checkout of this repo (the script only creates the worktree; `--seed` runs the seed in it):

```sh
node .claude/skills/review-env/review-env.mjs up <ref> <role> --path ../money-tracker.online.worktrees/<branch-slug>-<role>-<tag> --seed [--extreme]
```

- `<ref>`: what to run, e.g. `origin/feat/budget`. `<role>`: `designer`, `ui-critic`, `tester`, `verifier` (picks the port range, see `dev-port`). `--port <n>` when the lead gave you one; if something already answers there, you get a free port instead, so read `URL`.
- `--path`: the brief's direct child of the primary checkout's sibling `../money-tracker.online.worktrees/`. Without it a branch/role slug plus random suffix goes there. In-repo and symlinked paths are refused. Existing legacy worktrees stay untouched.
- It prints `WORKTREE`, `URL`, and, with `--seed`, JSON with `email`, `password` and `storageState`. The password is throwaway. e2e against this server, from `WORKTREE`: `E2E_REUSE_SERVER=1 E2E_PORT=<port from URL> pnpm -F @mt/web e2e e2e/<name>.spec.ts`.
- Use only worktrees and servers you created. `up` writes an owner marker into each worktree it creates and refuses any other existing path, including a path it made for another role. Run `up` again on your own path for a follow-up round: it moves the worktree to the new commit and restarts the server, and the install is quick.
- When you are done: `node .claude/skills/review-env/review-env.mjs down <path>`. This stops the server and removes the worktree, and only for a path `up` created. Add `--keep-worktree` to stop only the server.

What it does, so you do not repeat it by hand: `git worktree add --detach`, copies the main checkout's `apps/api/.dev.vars` (never printed) and lists every agent port 5180-5229 in its `TRUSTED_ORIGINS`, `pnpm install --frozen-lockfile`, `db:migrate`, `vite dev --port <port> --strictPort`, and waits for `/login`. Logs are in `<path>/.design-review/env/`.

## Seed data

`--seed` runs `seed.mts` from `WORKTREE`, so the data is the PR branch's. To run it alone against a server you started,
run the copy in your own worktree on the PR branch, never the main checkout's, which seeds `develop`'s local data:

```sh
node <WORKTREE>/.claude/skills/review-env/seed.mts <url> [--out <dir>] [--extreme]
```

It signs up through `/api/auth`, with no browser, and creates data with PLN as the base currency:

- an account of every type, including zero-balance accounts, one in EUR and one in USD
- credit cards in every Credit utilization state: under 40%, 40 to 70% (in EUR), about 92%, over the limit, a positive
  balance, one excluded from statistics and one archived
- six months of transactions; several on one day have distinct times, and today has two expenses
- two transfers, one between currencies
- 8 budget lines this month: Transport overspent, Gifts spent with a zero budget, Health near its limit, and some
  spending in no line
- goals: in progress, with no date, reached with a date, reached without a date, overdue, one with no accounts, one on
  the EUR account (no stored rate, so its progress counts the account as zero) and one paused
- recurring payments, up to date except one overdue; one due soon, an income and one in EUR, which the dashboard leaves
  out of its total while no rate is stored
- tags and payees; the four newest expenses have a payee or tags, up to all of them

`--extreme` adds:

- an 83-character email
- long and unbroken names, a long payee and a long tag on the newest transactions
- 11- and 12-digit and negative amounts: a card far over an 11-digit limit, a budget line, a goal and a monthly payment
- a daily recurring payment, so the next 30 days hold more payments than the dashboard lists

Signed in, headless:

- Playwright script: `browser.newContext({ storageState })`.
- Playwright MCP: sign in at `/login` with the printed email and password.

After you change `seed.mts`, typecheck it from `apps/web`: `pnpm exec tsc --noEmit --strict --noUncheckedIndexedAccess --target es2022 --module nodenext --moduleResolution nodenext --types node --skipLibCheck ../../.claude/skills/review-env/seed.mts`.

Add your own data on top through `/api` only if the surface needs more. There are no exchange rates in local D1, so send `refAmount` or `refInitialBalance` for amounts that are not in PLN.
