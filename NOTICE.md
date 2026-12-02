# NOTICE

money-tracker.online is a modified version of **MoneyMatter**
(https://github.com/letehaha/moneymatter), Copyright (C) 2025 Dmytro Svyrydenko
and MoneyMatter contributors, licensed under the GNU Affero General Public
License v3.0 (AGPL-3.0-only). See [LICENSE](./LICENSE) and
[LICENSING.md](./LICENSING.md).

## Origin of this code

- Upstream commit: `ddbec6b154d2aa97871ff1ea945288badcb9984e` (2026-12-01),
  which is after the AGPL relicensing commit `1befaf9a3` (April 2026).
- This repository starts from a snapshot of that commit. Upstream history is
  intentionally NOT included, because history before the relicensing is under
  CC BY-NC-SA 4.0.

## Modifications

Modified from 2026-12-01 onward by the money-tracker.online contributors.
The upstream snapshot lives unmodified in `legacy/moneymatter/` and is the porting source; new code is under `apps/`, `packages/` and `spikes/`.
Initial snapshot changes: `packages/landing` and `packages/docs` (MoneyMatter
marketing site and documentation, including branding and media) were not
imported. Further changes (Cloudflare port, removal of bank integrations,
billing and UI rewrite) are recorded in the git history of this repository.

## Trademarks and branding

The names "MoneyMatter" and its logos are not licensed for use by this project
and will be replaced.

## Source availability (AGPL section 13)

Users interacting with a hosted instance of this software must be offered its
corresponding source: https://github.com/design4pro/money-tracker.online

## Fonts

The web app self-hosts Inter, Sora and JetBrains Mono through the `@fontsource-variable/*`
packages. All three are licensed under the SIL Open Font License 1.1.
