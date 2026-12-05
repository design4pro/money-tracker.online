# money-tracker.online

Cloudflare-native port of MoneyMatter (AGPL-3.0). Monorepo: pnpm + Turborepo, TypeScript.

- Layout and plan: `README.md`, port status `docs/cloudflare-port/PARITY.md`. Ledger decisions: `spikes/ledger-d1/README.md`.
- Agent team: the `lead` agent routes tasks to specialists in `.claude/agents/`; see `docs/agents/README.md`.
- Autonomous delivery follows `docs/agents/SDLC.md`: frozen AC-n, baseline, findings register, at most 2 repair cycles and independent PASS on current head.
- Never read or print `.dev.vars`, `.env*` or credentials; risky actions and who runs them: `docs/agents/OPTIMIZATION.md`.
- Never remove existing user worktrees.

<important if="you are committing, opening a PR, or running format, lint, typecheck or tests">

- Checks before a PR: `check:gate` (`.claude/skills/agent-handoff/checks.md`): `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`.

</important>

<important if="you are handling money amounts or writing to the ledger">

- TEXT decimals handled with big.js, never JS floats. Ledger writes go through a per-user Durable Object.

</important>

<important if="you are reading, porting from or touching legacy/moneymatter/">

- `legacy/moneymatter/` is the upstream snapshot we port from. Do not build or edit it; copy logic out and keep the AGPL notices (`NOTICE.md`).

</important>

<important if="you are committing, creating a branch or worktree, pushing, or opening or merging a PR">

- Cut branches from `origin/develop` and open PRs against `develop` (merging deploys staging). `main` only receives the automatic release PR from `develop`; only Rafał merges it, triggering production CI. Do not push to `main`, `develop` or the frozen `staging` branch.
- Worktrees belong outside the checkout: `../money-tracker.online.worktrees/<branch-slug>`.

</important>

<important if="you are building or changing UI">

- shadcn/ui only: `apps/web/src/components/ui` holds the official sources, `components.json` is the config. The shadcn MCP server (`.mcp.json`) and skill (`.agents/skills/shadcn`) are set up.
- Add components from `apps/web`: `pnpm dlx shadcn@latest add <name>`.
- Keep the accessibility deviations marked in the component files (focus ring strength, `border-input` on outline buttons, link and destructive tokens).

</important>

<important if="you are writing or editing code comments">

- Comments describe the current code, not its history.

</important>
