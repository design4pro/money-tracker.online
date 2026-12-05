---
name: merge-risk
description: Merge-risk assessment of a PR into `develop`, posted as the PR comment the guard hook reads before an agent merge. Use before any agent merge, or when the lead or the user asks how risky a PR is.
metadata:
  credits:
    - skill: merge-risk
      author: Warp (Denver Technologies, Inc.)
      url: https://github.com/warpdotdev/common-skills/blob/main/.agents/skills/merge-risk/SKILL.md
      license: MIT
    - skill: pr
      author: Matt Pocock
      url: https://github.com/mattpocock/skills/blob/main/skills/engineering/pr/SKILL.md
      license: MIT
---

# Merge risk

Adapted from Warp's `merge-risk` skill, which credits Matt Pocock's `pr` skill. Both are MIT; the notices are in `LICENSE` next to this file.

The assessment covers one commit: the PR's head SHA when you read it. A push after that makes your comment stale, and the guard hook ignores it.

## Steps

1. `gh pr view <n> --json number,title,body,baseRefName,headRefOid,files,changedFiles`, then `gh pr diff <n>`. Read every changed file in context, not only the hunks. Note `headRefOid`.
2. Reject stale PASS evidence: all reviewer verdicts and required checks must match the current head. Check the durable run/findings and shared two-repair budget (`docs/agents/SDLC.md`); unrelated findings are registered, not silently fixed. Gather the evidence: the plan (`docs/plans/<slug>.md`), the verdicts from the brief (verifier, and ui-critic for UI changes), and `gh pr checks <n>`.
3. Give every category below a verdict. Each ⚠️ or 👀 lists its gaps as short bullets with file links.
4. Score it (below), take the level, and count the ⚠️ verdicts (`warn`).
5. Write the comment to a file in your scratchpad (a quoted heredoc, `cat > <file> <<'EOF'`, when you have no Write tool) and post it with `gh pr comment <n> --body-file <file>`. Post a fresh one after every push.

## Categories

- **Alignment** (poor ⚠️ / decent 👀 / good ✅): the code does what the PR body, plan and issue say. Assumptions and drive-by changes are written down.
- **Impact** (large ⚠️ / medium 👀 / small ✅): the blast radius is contained. Consider consumers of shared code (`packages/*`, `components/ui/`, `money.tsx`), layout at phone width, and API shape. Any of these sensitive areas makes Impact ⚠️, whatever the diff size:
  - the ledger and `LedgerDO` (`apps/api/src/ledger-do.ts`, `packages/ledger`)
  - money arithmetic: big.js and TEXT decimals (`packages/db/src/money.ts`, `packages/ledger/src/amounts.ts`, any amount math)
  - D1 migrations (`**/migrations/**`) and the Drizzle schema (`packages/db/src/schema`)
  - Better Auth and sessions (`packages/auth`, `apps/api/src/middleware/auth.ts`, `apps/web/src/lib/auth-client.ts`, the `/api/auth` mount and `requireSession` in `apps/api/src/app.ts`)
  - secrets, `wrangler.*` config and bindings, `.dev.vars*`
  - deploy and build config: root and `apps/*/package.json` (the deploy scripts), `pnpm-lock.yaml`, `turbo.json`, `apps/*/{vite,astro}.config.*`
  - cron triggers (`triggers.crons` in `wrangler.jsonc`, the `scheduled` handler in `apps/api/src/index.ts`)
  - `.claude/hooks`, `.claude/agents`, `.claude/skills`, `.claude/settings.json` and `.claude/settings.local.json`
  - `CLAUDE.md`, `.mcp.json`, `.agents/` (vendored skills), `legacy/` (the upstream snapshot), `NOTICE.md`,
    `LICENSING.md`, `LICENSE`
  - `.github/` (CI, Dependabot, templates)
- **Verification** (poor ⚠️ / decent 👀 / good ✅): the behaviour is proven. ✅ needs a verifier PASS on this head.
  - UI changes (`apps/web/src`, `apps/site`) need a ui-critic PASS and screenshots of the changed screens; without both, ⚠️.
  - API changes (`apps/api`, `packages/*`) need tests that cover the changed behaviour, including the error case; without them, ⚠️.
  - Untested edge cases are listed in the PR; link the code that handles them.
- **Rollback cost** (high ⚠️ / medium 👀 / low ✅): one-way doors are ⚠️. These are D1 migrations, and data writes such as backfills, remote D1 commands, and changes to what `LedgerDO` stores. A revert also has to undo config, bindings or anything already sent to users, so those are 👀. Plain code reverted by one revert commit is ✅.
- **Error detection** (poor ⚠️ / decent 👀 / good ✅, N/A ✅): a failure in a critical flow shows up before a user reports it. Check that errors reach Workers Logs (`observability` in each `wrangler.jsonc`, the API error handler in `apps/api/src/lib/errors.ts`) or Sentry where the app reports to it. Swallowed errors (`catch {}`, a fallback value that hides a failure, an un-awaited promise) make it 👀 or ⚠️.

## Score

Verdict values: ⚠️ = 3, 👀 = 2, ✅ = 1. Weights: Impact 2, Verification 2, Rollback cost 1.5, Error detection 1, Alignment 1.

Score = Σ(value × weight) / 7.5. The level is **low** under 1.5, **medium** from 1.5 up to 2.25, and **high** at 2.25 or more. Keep the number and its working out of the comment.

An agent merges only at low with `warn=0`. One ⚠️ can still score low (Rollback ⚠️ alone is 1.40), so any ⚠️ sends the PR to the user with this assessment.

## Comment

The first line is machine-read by `.claude/hooks/guard.mjs`. Write it exactly, with the count of ⚠️ verdicts and the full 40-character head SHA:

```
<!-- merge-risk: <low|medium|high> warn=<count> sha=<headRefOid> -->
**Merge risk: <level>**

**Alignment:** <verdict>
- <gap, with a link>

**Impact:** <verdict>
- ...

**Verification:** <verdict>

**Rollback cost:** <verdict>

**Error detection:** <verdict>
```

Link files at the assessed commit: `[path:line](https://github.com/design4pro/money-tracker.online/blob/<headRefOid>/<path>#L<line>)`. A ✅ category needs no bullets.
