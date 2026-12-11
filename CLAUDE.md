# money-tracker.online

Cloudflare-native port of MoneyMatter (AGPL-3.0). Monorepo: pnpm + Turborepo, TypeScript.

- Layout and setup: `README.md`. Port status: `docs/cloudflare-port/PARITY.md`. Ledger decisions: `spikes/ledger-d1/README.md`. Agent roles and flow: `docs/agents/README.md`. Code judgement rules: `CODING_STANDARDS.md`.
- Commands: package.json scripts. Check before a PR: `pnpm check` (what CI's check job runs), plus e2e for UI or API changes (`pnpm e2e:web`, `pnpm e2e:site`).
- Run checks only through the package.json scripts (`pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check`, the scoped scripts below), never a command built on the fly (`oxfmt --check <files>`, `oxlint <path>`, a direct `vitest` or `tsc` call). If a script fails because the worktree has no `node_modules`, run `pnpm install --frozen-lockfile` there and run the same script again. If a check you need has no script, add the script in a PR and use that.
- Scoped scripts: `pnpm e2e:web <spec...>`, `pnpm e2e:site <spec...>` (each takes a free port per worktree), `pnpm e2e:web:burn-in <spec...>` (what CI's burn-in job runs), `pnpm -F @mt/web e2e:trace <trace.zip>`, `pnpm -F <pkg> test [file]`, `pnpm -F <pkg> typecheck`, `pnpm -F @mt/web db:migrate` (local D1), `pnpm -s dev:port <role>`, `pnpm setup:worktree` (a fresh worktree).
- Reply in the language the user writes in. Repo files, commits, PR bodies and comments are in English. Personal preferences go in a git-ignored `CLAUDE.local.md`.
- Never read or print `.dev.vars`, `.env*` or credentials.
- Comments describe the current code, not its history.

<important if="you are handling money amounts or writing to the ledger">

- TEXT decimals handled with big.js, never JS floats. Ledger writes go through the per-user `LedgerDO` Durable Object.

</important>

<important if="you are reading, porting from or touching legacy/moneymatter/">

- `legacy/moneymatter/` is read-only upstream. Do not build or edit it; copy logic out and keep the AGPL notices (`NOTICE.md`).

</important>

<important if="you are committing, creating a branch or worktree, pushing, or opening or merging a PR">

- Cut branches from `origin/develop` (worktrees in `../money-tracker.online.worktrees/<slug>`) and open PRs against `develop`; merging deploys staging. `main` only receives the automatic release PR; the lead agent (`matt`) or a maintainer merges it once its required checks and the staging deploy of its head are green. Do not push to `main` or `develop`; the retired `staging` branch is archived as the tag `archive/staging`.

</important>

<important if="you are building or changing UI">

- shadcn/ui only: `apps/web/src/components/ui` holds the official sources, `components.json` is the config. Add components from `apps/web` with `pnpm dlx shadcn@latest add <name>`.
- Keep the accessibility deviations marked in the component files (focus ring strength, `border-input` on outline buttons, link and destructive tokens).
- Follow `PRODUCT.md` and `DESIGN.md`.

</important>

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `design4pro/money-tracker.online`, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) sit alongside the existing `type:`/`status:`/`priority:` labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root, created as they're needed. See `docs/agents/domain.md`.
