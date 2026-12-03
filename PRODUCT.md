# Product

<!-- impeccable:product-schema 1 -->
<!-- Inferred from the repository (README.md, CLAUDE.md, apps/web) without an owner interview. Every section below is a reading of the code and docs; confirm or correct it with the product owner. -->

## Platform

web

## Users

People who track their own money: one person, or a household sharing one login, keeping a record of accounts, spending and budgets. They come back often for short visits (log a purchase, check a balance, look at the month) and sometimes for longer sessions (import a bank file, set up a budget, clean up categories). Some run their own copy of the app, because it is open source and self-hosted. (Inferred.)

## Product Purpose

An open-source, self-hosted budget tracker and personal finance app built on Cloudflare: accounts, transactions, transfers, budgets, goals, recurring payments, payees, tags, import and export, several currencies, and an MCP server so Claude and ChatGPT can read and write the ledger. Success means the numbers are right, easy to find and quick to enter. (From README.md.)

## Positioning

A Cloudflare-native port of MoneyMatter (AGPL-3.0): the whole stack runs on Workers, D1 and Durable Objects, so one person can host it cheaply, and an AI assistant can work with the ledger through MCP. (From README.md and CLAUDE.md.)

## Operating Context

- Used on a phone between other tasks (adding a purchase right after paying) and on a laptop for review and setup. Both widths matter: 375px and 1280px are the reference sizes.
- Light and dark mode follow the system setting.
- The interface is in English. Amounts are typed with a decimal point.

## Capabilities and Constraints

- Money is stored and sent as decimal strings and calculated with big.js. The interface never turns money into a JS number.
- Every ledger write goes through a per-user Durable Object.
- The web app is TanStack Start on a Worker, with shadcn/ui (new-york, neutral base) and lucide icons. UI is built from shadcn components only.
- Several currencies per user, with one base currency for totals. Exchange rates come from the ECB through a daily job.
- `legacy/moneymatter/` is the upstream source and is not edited; AGPL notices are kept.

## Brand Commitments

- The name is money-tracker.online, with its existing logo (`apps/web/src/components/logo.tsx`).
- The incumbent look stays: Cloudflare orange (#f6821f) for the primary action, Sora for headings, Inter for text, on Kumo neutral surfaces. Changes refine it; they do not replace it.

## Evidence on Hand

- No testimonials, user numbers, benchmarks or pricing exist in the repository. Do not invent any.

## Product Principles

1. The numbers come first: an amount is always readable, lined up and correct to the last digit.
2. Fast to enter, calm to review: adding a transaction takes seconds; reviewing a month never feels busy.
3. Honest states: loading, empty and failed screens say what happened and what to do next.
4. Works the same on a phone and a laptop: no feature is desktop-only.
5. The user owns the data: export, backup and self-hosting are first-class.

## Accessibility & Inclusion

WCAG 2.2 AA as the floor (already reflected in the code): visible focus everywhere, control borders at 3:1, focus rings and chart colours checked in both modes, meaning never shown by colour alone (money always carries its sign), 44px touch targets on touch screens, and reduced motion respected.
