# Kumo foundation: tokens, shadcn variants, new shadcn components

Branch: `feat/kumo-foundation`, cut from `origin/staging`, PR into `staging`.
Roadmap: Phase 1, step 0 (owner decisions D1 and ground rules 3, 4 and 5).

## Goal

The web app (and the marketing site) take on the look of Cloudflare's Kumo design system, built only from shadcn/ui:

- pure grey Kumo surfaces instead of the warm ones;
- Cloudflare orange `#f6821f` as the brand in both modes;
- Kumo status and chart colours;
- 1px rings instead of borders on surfaces;
- a card with a header strip ("LayerCard") and zebra tables;
- 36px controls (44px on touch) and 100ms transitions.

We keep Sora and Inter, the blue 3px focus ring, and every accessibility rule we already have.

Colour lives in one token file that both apps import. Components use only semantic tokens: no raw Tailwind colours and no `dark:` colour classes. A unit test enforces this.

We also add ten shadcn components that later steps need. They are added only, not used yet.

Out of scope, because later roadmap steps own them:

- switching the app sidebar to `variant="inset"` and regrouping it (`feat/sidebar-accounts-tree`);
- rebuilding the dashboard into a widget grid (`feat/dashboard-grid`);
- any use of the new components.

## Facts found while planning (they shape the plan)

1. **A colour token named `base` breaks `text-base`.** In Tailwind 4.3.5, defining `--color-base` makes `text-base` set a colour and drop its font size. I checked this with the repo's compiler. The fix is to register `base` under `--background-color-base` (so `bg-base` works and `text-base` stays 16px). Text colours go under `--text-color-*`. The `text-*` utilities read that namespace before `--color-*`, which is how Kumo gives `text-success` (AA text step) and `bg-success` (solid) different values.
2. **Tailwind only outputs theme variables it sees in use.** Charts build `var(--color-chart-N)` at runtime, so the colour block must be `@theme static`.
3. **Several raw Kumo values fail WCAG AA in light mode** (table under "Contrast"). Four tokens get a darker light-mode step: subtle text, warning text, brand text and placeholder.
4. **We keep Tailwind's type scale instead of Kumo's.** Kumo redefines `text-base` as 14px and `text-sm` as 13px. That would make iOS zoom into inputs (inputs need 16px on phones). It would also shrink every shadcn component, because they use `text-sm` for body text. So body text stays `text-sm` (14px), and the 13px "small" size becomes a new `text-caption`.
5. **Nothing sets `data-mode` yet,** and `light-dark()` follows `color-scheme`, not the attribute. The token file adds `color-scheme` rules for `[data-mode]`, so the documented override works.
6. **Bugs in the current shadcn sources that this plan fixes:**
   - The destructive button replaces the blue focus ring with a 20% red one (`focus-visible:ring-destructive/20`).
   - Badge `link` and the Field description link hover use `text-primary`, which is orange text and fails 4.5:1 in light mode.
7. **The palette shrinks from 7 colours to 6,** so `MAX_SLICES` in `apps/web/src/lib/shares.ts` goes from 7 to 6.

## Changes

### 1. Docs first

#### `DESIGN.md`

Rewrite these parts. Keep everything else, including the Money, Row actions, Form dialogs, Filters and Page states rules.

**Front matter `colors:`** Replace the whole block with the token set below: same names as `tokens.css`, values copied verbatim from it, and a `# ≈ hex` comment for readers.

- **Surfaces:** canvas, base, elevated, recessed, tint, fill, fill-hover, interact, overlay, control, contrast.
- **Lines:** hairline, line, line-control, focus.
- **Brand:** brand, brand-hover, brand-foreground.
- **Status:** info, success, warning, danger, each with `-tint`.
- **Text:** text-default, text-strong, text-subtle, text-inactive, text-placeholder, text-link, text-info, text-brand, text-success, text-danger, text-warning.
- **Charts:** chart-1..6, chart-other, chart-income, chart-expense, chart-warning, chart-neutral, chart-disabled, chart-skeleton, chart-seq-1..5.

**Front matter, other keys:**

- `typography.caption.fontSize`: `'0.8125rem'`, `lineHeight: 1.38`.
- `spacing.control`: `'2.25rem'`; `spacing.control-sm`: `'2rem'`; `spacing.touch` stays `'2.75rem'`.
- In `components:`:
  - `button-primary` uses `{colors.brand}` and `{colors.brand-foreground}`;
  - `button-outline` and `input` use `{colors.control}`;
  - `button-destructive` uses `{colors.text-danger}`;
  - `progress` and `filter-chip` keep their roles under the new names;
  - add `layer-card` (frame `{colors.elevated}`, panel `{colors.base}`, rounded `{rounded.xl}`) and `table` (`{colors.base}`, zebra `{colors.elevated}`).

**Overview** (lines 147 and 155–157). Replace "warm off-whites (or warm near-blacks…)" with:

> Surfaces are neutral greys from Cloudflare's Kumo system, layered by tone: a canvas page, white (or near-black) cards, a recessed sidebar.

The Key Characteristics bullets become:

- Kumo neutral surfaces with one orange brand colour.
- Surfaces separated by tone and a 1px ring, not by borders or large shadows.
- Cards where they group things; a header-strip card (LayerCard) for dashboard widgets.

Add one bullet:

- Short state changes: 100ms.

**Colors** (lines 161–202). Replace with:

- **One intro sentence:** "Colours are Kumo's semantic tokens (https://kumo-ui.com/colors/, MIT; see NOTICE.md) with Cloudflare orange as the brand. Names say what a colour is for, never what hue it is."
- **The token table** below.
- **The chart section** below.
- **The named rules:** keep Orange Means Act and Sign Before Colour, and add the No Raw Colour Rule and the Text Step Rule.

Token table (light / dark; `tokens.css` holds the exact oklch values):

| Token                             | Utility (shadcn name)                               | Light                                 | Dark                                  | Use                                                               |
| --------------------------------- | --------------------------------------------------- | ------------------------------------- | ------------------------------------- | ----------------------------------------------------------------- |
| canvas                            | `bg-canvas` (`bg-background`)                       | ≈ #fbfbfb                             | ≈ #030303                             | the page                                                          |
| base                              | `bg-base` (`bg-card`, `bg-popover`)                 | #ffffff                               | ≈ #0f0f0f                             | cards, tables, menus, dialogs, sheets                             |
| elevated                          | `bg-elevated`                                       | ≈ #f8f8f8                             | ≈ #060606                             | LayerCard frame and header strip, even table rows                 |
| recessed                          | `bg-recessed` (`bg-muted`, `bg-sidebar`)            | ≈ #f2f2f2                             | ≈ #0b0b0b                             | sidebar, muted fills, tab lists, filter chips, dialog veil        |
| tint                              | `bg-tint` (`bg-accent`)                             | ≈ #f5f5f5                             | ≈ #262626                             | hover on ghost and outline controls and menu items                |
| fill                              | `bg-fill` (`bg-secondary`, `bg-sidebar-accent`)     | ≈ #e5e5e5                             | ≈ #262626                             | secondary buttons, selected rows, current sidebar page, skeletons |
| fill-hover                        | `bg-fill-hover`                                     | ≈ #f3f3f3                             | ≈ #262626                             | hover on a fill                                                   |
| interact                          | `bg-interact`                                       | ≈ #d4d4d4                             | ≈ #404040                             | pressed state                                                     |
| overlay                           | `bg-overlay`                                        | ≈ #f7f7f7                             | ≈ #262626                             | reserved                                                          |
| control                           | `bg-control`                                        | #ffffff                               | ≈ #171717                             | inside of inputs, selects, checkboxes, outline buttons            |
| contrast                          | `bg-contrast`                                       | ≈ #020202                             | ≈ #fafafa                             | reserved (inverted highlight)                                     |
| hairline                          | `ring-hairline`                                     | ≈ #ebebeb                             | ≈ #262626                             | LayerCard frame, light dividers                                   |
| line                              | `ring-border`, `border-border`                      | black at 10%                          | ≈ #333333                             | decorative rings and separators                                   |
| line-control                      | `border-input`                                      | #808080                               | #737373                               | the boundary of every control; 3:1 on every surface               |
| focus                             | `ring-ring`                                         | #2a5fe0                               | #7ea2ff                               | the 3px focus ring                                                |
| brand                             | `bg-brand` (`bg-primary`)                           | #f6821f                               | #f6821f                               | the one primary action, selected state, progress                  |
| brand-hover                       | `bg-brand-hover`                                    | brand, 10% darker                     | same                                  | hover on brand                                                    |
| brand-foreground                  | `text-brand-foreground` (`text-primary-foreground`) | #1d0f03                               | #1d0f03                               | text on brand (white fails 4.5:1)                                 |
| info / success / warning / danger | `bg-info`, `bg-success`, `bg-warning`, `bg-danger`  | #2b7fff / #009966 / #fa8900 / #fb2c36 | #2b7fff / #00d492 / #db6809 / #e7000b | icons, dots, small bars; never text                               |
| *-tint                            | `bg-info-tint` and so on                            | Kumo tints                            | Kumo tints                            | Badge and Alert backgrounds                                       |
| text-default                      | `text-default` (`text-foreground`)                  | ≈ #171717                             | ≈ #f5f5f5                             | body text                                                         |
| text-strong                       | `text-strong`                                       | ≈ #0a0a0a                             | ≈ #fafafa                             | emphasis                                                          |
| text-subtle                       | `text-subtle` (`text-muted-foreground`)             | #666666                               | ≈ #a1a1a1                             | secondary text, captions, placeholders                            |
| text-inactive                     | `text-inactive`                                     | ≈ #d4d4d4                             | ≈ #525252                             | disabled text only                                                |
| text-link / text-info             | `text-link`, `text-info`                            | ≈ #193cb8                             | ≈ #51a2ff                             | links, info text                                                  |
| text-brand                        | `text-brand`                                        | #b04a00                               | #f6821f                               | orange as text                                                    |
| text-success                      | `text-success`                                      | ≈ #006045                             | ≈ #a4f4cf                             | income, positive change                                           |
| text-danger                       | `text-danger` (`text-destructive`)                  | ≈ #c10007                             | ≈ #ff6467                             | negative level, overdue, destructive                              |
| text-warning                      | `text-warning`                                      | ≈ #a24f00                             | ≈ #ff8904                             | notices                                                           |

Text below the table:

- Four light-mode values are darker than Kumo's so they reach 4.5:1: `text-subtle`, `text-warning`, `text-brand` and `text-placeholder`.
- Two values are ours, not Kumo's, so they reach 3:1: `line-control` and `focus`. Kumo uses a 10% black line for inputs and a neutral 1.5px focus ring.
- `test/tokens.test.ts` checks every pair listed under "Contrast" in this plan.

Chart section (replaces "### Chart"):

- **Categorical** `chart-1`..`chart-6`, in this order: `#4290F0`, `#F5B647` (dark `#EEB720`), `#E8649D`, `#8D58EE`, `#50C3B6`, `#D37536`.
  - Use for series that have no meaning of their own, such as categories and accounts.
  - The 7th series and later are grouped into "Other" (`chart-other`: `#CBCBCB`, dark `#878787`). A category never shares a colour.
- **Semantic**, for polarity and state. Use these whenever the colour means something.
  - `chart-income` `#00A63E`: income, positive.
  - `chart-expense` `#FC574A`: expenses, over a limit.
  - `chart-warning` `#F8A054`: near a limit, recurring "due".
  - `chart-neutral` `#B9D6FF` (dark `#8EC5FF`): a target or a comparison.
  - `chart-disabled` (= other): no data.
  - `chart-skeleton` `#DDDDDD` (dark `#5C5C5C`): loading.
  - Cash flow, budget, credit utilization and recurring "due" use these.
- **Sequential** `chart-seq-1`..`5`: `#E1EAF4 → #8EBCF6 → #4290F0 → #0E58B4 → #03254F`. Dark mode runs the ramp in reverse. Use it for heatmaps such as spending by day.
- **Contrast:**
  - In dark mode every categorical and semantic colour reaches 3:1 on `base`.
  - In light mode `chart-2`, `chart-5`, `chart-other`, `chart-warning`, `chart-neutral` and `chart-disabled` do not (1.5–2.1:1).
  - They are allowed only because of the Chart Text Rule: the figures are in text next to the chart, so the marks are not needed to understand it (WCAG 1.4.11).
  - Skeleton and the sequential ramp are decorative or always labelled.
  - See open question 1.
- **Drawing:**
  - Charts use shadcn Chart with `color: 'var(--chart-N)'` (or a semantic `var(--color-chart-income)`) in `ChartConfig`.
  - Never use the `theme` key: shadcn's `.dark` selector does not match our dark mode, while `light-dark()` tokens switch on their own.
  - Pie and donut slices are separated by a 2px `var(--card)` stroke.
  - Legend swatches differ in shape as well as colour.

New named rules (add to Colors):

- **The No Raw Colour Rule.** Components use semantic tokens only. No Tailwind palette classes (`bg-blue-500`, `text-red-600`, `bg-black/50`), no `dark:` colour classes, no hex in TSX. `dark:` stays allowed for things that are not colour, such as swapping the logo (`dark:hidden`). `test/colour-rules.test.ts` enforces this.
- **The Text Step Rule.** A status or brand colour used as text takes its `text-*` token, never the solid. `text-success`, `text-danger`, `text-warning` and `text-brand` already resolve to the AA step.
- **The Chart Text Rule.** Every chart has a table or list with the same figures beside it, and every progress bar has its figure in text. This is what allows chart colours below 3:1.

**Typography.**

- Caption becomes Inter 400, 13px (`text-caption`).
- Add one sentence: "Badges, keyboard hints and chart ticks stay at 12px (`text-xs`). Body text is 14px (`text-sm`); inputs are 16px below 768px so iOS does not zoom."

**Layout, Controls** (line 248). Replace with:

> Inputs, selects and buttons are 36px tall (small 32px, large 40px). On a touch screen (`pointer: coarse`) every control and row action grows to 44px.

Add a **Grids** sentence:

> Widget grids use `grid-cols-1 md:grid-cols-2 xl:grid-cols-3` with `gap-4`.

**Tables.** Add to the Tables bullets:

> A table sits in a table surface: `base`, a 1px `line` ring, `shadow-xs`, rounded 0.75rem, and zebra rows (even rows `elevated`), without row borders. Hover is `muted`; a selected row is `fill`. Inside a card the table drops its own surface and keeps the zebra. Cell padding is unchanged, so the fixed column widths hold.

**Elevation & Depth** (lines 260–266). Replace with:

> Depth comes from tone and a 1px ring. Surfaces (cards, tables, menus, popovers, dialogs, alerts) draw a 1px `line` ring plus `shadow-xs`; floating layers (menus, popovers, dialogs, sheets) use `shadow-md` or `shadow-lg`. Controls keep a real 1px `border-input` border, because a ring would be replaced by the focus ring and the boundary must reach 3:1.

Rename the rule to **The Ring Over Border Rule:** "Separate a surface by tone or a 1px ring. Do not add a border or a larger shadow."

**Motion** (new section after Shapes):

> State changes (colour, background, shadow) take 100ms (`--default-transition-duration`). Layout motion keeps its own timing: sidebar collapse 200ms, dialog fade 200ms, sheet slide 300/500ms. With reduced motion everything is instant, as now.

**Shapes.** Unchanged: controls 0.5rem, cards and dialogs 0.75rem.

**Components:**

- **Buttons.**
  - Shape: 0.5rem, 36px tall, 44px on touch.
  - Outline: `control` background with a `border-input` border.
  - Focus: "3px `focus` ring", and add "also on destructive buttons".
- **Cards.** Add:
  > `Card variant="layer"` is the LayerCard: an `elevated` frame with a `hairline` ring, a header strip (title, description, action) on the frame, and the content on a `base` panel with a `fill` ring. The panel is part of the same card, so it does not break "no card inside a card". Dashboard widgets use it; settings sections and goals use the plain card.
- **Inputs and native controls.**
  - Inputs and selects are 36px (44px on touch), with a `control` background and a `border-input` border.
  - Progress: a track in 20% brand with a brand fill. Its figure is always printed in text.
- **Navigation.**
  - Sidebar on `recessed`; the current page uses `fill`.
  - Bottom navigation: the current page is bold in `text-brand`.
- **Badges and alerts** (new short section). Status variants `info | success | warning | danger` use the `-tint` background and the `text-*` colour, with no ring. Destructive alerts use `danger`.

**Do's and Don'ts.**

- Don't (line 375) becomes:
  > Don't add colours, font sizes or shadows outside this file and `apps/web/src/tokens.css`; add the token in both first.
- Add a Don't:
  > Don't use a palette class, a hex value or a `dark:` colour class in a component.

#### `PRODUCT.md`

- Line 39 becomes:
  > - The incumbent look stays: Cloudflare orange (#f6821f) for the primary action, Sora for headings, Inter for text, on Kumo neutral surfaces. Changes refine it; they do not replace it.
- Line 56 ("Accessibility"): add after "control borders at 3:1": "focus rings and chart colours checked in both modes".

#### `NOTICE.md`

Add a section after "Fonts":

```markdown
## Kumo

The design tokens (`apps/web/src/tokens.css`), chart palettes and several component styles (surface layering, the
layered card, zebra tables, control sizes, transition timing) follow Kumo, Cloudflare's design system
(https://github.com/cloudflare/kumo, package `@cloudflare/kumo` 2.19.1). No Kumo code is a dependency; values and
class patterns were copied and adapted. Kumo is licensed under the MIT License:

MIT License

Copyright (c) 2026 Cloudflare, Inc.

<the full MIT permission text, verbatim from the package LICENSE: "Permission is hereby granted, free of charge, …
THE SOFTWARE.">
```

The implementer pastes the full standard MIT text: the permission paragraph, the "above copyright notice" condition and the warranty disclaimer.

### 2. The token file `apps/web/src/tokens.css` (new, shared by both apps)

`apps/web/src/styles.css` keeps:

- the imports (`tailwindcss`, `tw-animate-css`, fonts);
- then `@import './tokens.css';`;
- then its `@layer base` block.

Inside `@layer base`, change two lines:

- `::selection` uses `color-mix(in oklab, var(--color-brand) 28%, transparent)`;
- native `accent-color` uses `var(--color-brand)`.

Everything colour-related moves into `tokens.css`:

```css
/*
 * Design tokens for apps/web and apps/site (apps/site imports this file). DESIGN.md (Colors) documents each one.
 * Values follow Cloudflare Kumo's semantic tokens (MIT, see NOTICE.md) with orange as the brand.
 * Each colour is one light-dark() pair. Components use these names or the shadcn names below, never palette colours.
 */

/* Dark mode follows the system unless `<html data-mode="light|dark">` forces one. */
@custom-variant dark {
  /* the current block from styles.css:11-20, unchanged */
}

:root {
  color-scheme: light dark;
}
:root[data-mode='light'] {
  color-scheme: light;
}
:root[data-mode='dark'] {
  color-scheme: dark;
}

/* `static` emits every token, because charts build `var(--color-chart-N)` names at runtime. */
@theme static {
  --color-canvas: light-dark(oklch(98.75% 0 0), oklch(10% 0 0));
  /* `base` is registered for backgrounds only: a `--color-base` would turn `text-base` into a colour. */
  --background-color-base: light-dark(#fff, oklch(17% 0 0));
  --color-elevated: light-dark(oklch(98% 0 0), oklch(12% 0 0));
  --color-recessed: light-dark(oklch(96% 0 0), oklch(15% 0 0));
  --color-tint: light-dark(oklch(97% 0 0), oklch(26.9% 0 0));
  --color-fill: light-dark(oklch(92.2% 0 0), oklch(26.9% 0 0));
  --color-fill-hover: light-dark(oklch(96.5% 0 0), oklch(26.9% 0 0));
  --color-interact: light-dark(oklch(87% 0 0), oklch(37.1% 0 0));
  --color-overlay: light-dark(oklch(97.5% 0 0), oklch(26.9% 0 0));
  --color-control: light-dark(#fff, oklch(20.5% 0 0));
  --color-contrast: light-dark(oklch(8.5% 0 0), oklch(98.5% 0 0));

  --color-hairline: light-dark(oklch(93.5% 0 0), oklch(26.9% 0 0));
  --color-line: light-dark(oklch(14.5% 0 0 / 0.1), oklch(32% 0 0));
  /* Accessibility deviation from Kumo: control borders reach 3:1 on every surface (WCAG 1.4.11). */
  --color-line-control: light-dark(oklch(60% 0 0), oklch(55.6% 0 0));
  /* Accessibility deviation from Kumo: a blue focus ring, drawn 3px wide by the components (WCAG 2.4.11). */
  --color-focus: light-dark(#2a5fe0, #7ea2ff);

  /* Cloudflare orange in both modes. Text on it is dark, because white reaches only 2.6:1. */
  --color-brand: #f6821f;
  --color-brand-hover: color-mix(in oklch, #f6821f, black 10%);
  --color-brand-foreground: #1d0f03;

  /* Status solids (icons, dots, small bars) and tints (Badge and Alert backgrounds). Text uses --text-color-*. */
  --color-info: oklch(62.3% 0.214 259.815);
  --color-info-tint: light-dark(oklch(93.2% 0.032 255.6 / 0.45), oklch(38% 0.145 265.5 / 0.22));
  --color-success: light-dark(oklch(59.6% 0.145 163.225), oklch(76.5% 0.177 163.223));
  --color-success-tint: light-dark(oklch(96.2% 0.043 156.7 / 0.57), oklch(39.3% 0.096 152.3 / 0.2));
  --color-warning: light-dark(oklch(73.9% 0.177 58.2), oklch(64.5% 0.168 50));
  --color-warning-tint: light-dark(oklch(93.1% 0.107 94.6 / 0.2), oklch(35.3% 0.079 65 / 0.37));
  --color-danger: light-dark(oklch(63.7% 0.237 25.331), oklch(57.7% 0.245 27.325));
  --color-danger-tint: light-dark(oklch(93.6% 0.032 17.7 / 0.42), oklch(42.9% 0.176 28.7 / 0.17));

  /* Text colours. `text-*` utilities read this namespace before --color-*, so `text-success` is the AA step. */
  --text-color-default: light-dark(oklch(20.5% 0 0), oklch(97% 0 0));
  --text-color-strong: light-dark(oklch(14.5% 0 0), oklch(98.5% 0 0));
  /* Darker than Kumo's neutral-500 in light mode, so it reaches 4.5:1 on recessed, elevated, tint and fill. */
  --text-color-subtle: light-dark(oklch(51% 0 0), oklch(70.8% 0 0));
  /* Disabled text only; WCAG exempts it. */
  --text-color-inactive: light-dark(oklch(87% 0 0), oklch(43.9% 0 0));
  /* Same as subtle: Kumo's placeholder grey is below 4.5:1. */
  --text-color-placeholder: light-dark(oklch(51% 0 0), oklch(70.8% 0 0));
  --text-color-link: light-dark(oklch(42.4% 0.199 265.638), oklch(70.7% 0.165 254.624));
  --text-color-info: light-dark(oklch(42.4% 0.199 265.638), oklch(70.7% 0.165 254.624));
  /* Orange as text: a darker step in light mode, where #f6821f is 2.5:1. */
  --text-color-brand: light-dark(#b04a00, #f6821f);
  --text-color-success: light-dark(oklch(43.2% 0.095 166.913), oklch(90.5% 0.093 164.15));
  --text-color-danger: light-dark(oklch(50.5% 0.213 27.518), oklch(70.4% 0.191 22.216));
  /* Darker than Kumo's step in light mode, which is 4.0:1 on the canvas. */
  --text-color-warning: light-dark(oklch(52% 0.14 57.5), oklch(75% 0.183 55.934));

  /* Charts, categorical, in this order; the 7th series and later are grouped into "other". */
  --color-chart-1: #4290f0;
  --color-chart-2: light-dark(#f5b647, #eeb720);
  --color-chart-3: #e8649d;
  --color-chart-4: #8d58ee;
  --color-chart-5: #50c3b6;
  --color-chart-6: #d37536;
  --color-chart-other: light-dark(#cbcbcb, #878787);
  /* Charts, semantic: polarity and state. */
  --color-chart-income: #00a63e;
  --color-chart-expense: #fc574a;
  --color-chart-warning: #f8a054;
  --color-chart-neutral: light-dark(#b9d6ff, #8ec5ff);
  --color-chart-disabled: light-dark(#cbcbcb, #878787);
  --color-chart-skeleton: light-dark(#dddddd, #5c5c5c);
  /* Charts, sequential from low to high; dark mode runs the same ramp in reverse. */
  --color-chart-seq-1: light-dark(#e1eaf4, #03254f);
  --color-chart-seq-2: light-dark(#8ebcf6, #0e58b4);
  --color-chart-seq-3: #4290f0;
  --color-chart-seq-4: light-dark(#0e58b4, #a6bfdd);
  --color-chart-seq-5: light-dark(#03254f, #e1eaf4);

  /* Kumo's 13px small size, for captions; body text stays text-sm (14px). */
  --text-caption: 0.8125rem;
  --text-caption--line-height: 1.125rem;
  /* State transitions take 100ms unless a utility sets its own duration. */
  --default-transition-duration: 100ms;
}

/* shadcn names mapped onto the tokens. */
:root {
  --radius: 0.5rem;
  --background: var(--color-canvas);
  --foreground: var(--text-color-default);
  --card: var(--background-color-base);
  --card-foreground: var(--text-color-default);
  --popover: var(--background-color-base);
  --popover-foreground: var(--text-color-default);
  --primary: var(--color-brand);
  --primary-foreground: var(--color-brand-foreground);
  --secondary: var(--color-fill);
  --secondary-foreground: var(--text-color-default);
  --muted: var(--color-recessed);
  --muted-foreground: var(--text-color-subtle);
  --accent: var(--color-tint);
  --accent-foreground: var(--text-color-default);
  /* Destructive is used as text and as a fill, so it takes the AA text step, not the danger solid. */
  --destructive: var(--text-color-danger);
  --destructive-foreground: light-dark(#fff, #1d0f03);
  /* `border` is decorative (rings, separators); `input` is the control boundary and reaches 3:1. */
  --border: var(--color-line);
  --input: var(--color-line-control);
  --ring: var(--color-focus);
  --chart-1: var(--color-chart-1);
  /* … --chart-2 to --chart-6 the same way */
  --sidebar: var(--color-recessed);
  --sidebar-foreground: var(--text-color-default);
  --sidebar-primary: var(--color-brand);
  --sidebar-primary-foreground: var(--color-brand-foreground);
  --sidebar-accent: var(--color-fill);
  --sidebar-accent-foreground: var(--text-color-default);
  --sidebar-border: var(--color-line);
  --sidebar-ring: var(--color-focus);
}

@theme inline {
  /* fonts, radii and the --color-<shadcn name> block: copy from styles.css:94-130 unchanged */
}
```

Remove from the old `@theme inline` block:

- `--color-accent-text`, `--color-link`, `--color-success`, `--color-warning`;
- the four `color-mix` tints;
- `--color-chart-1..7` and `--color-chart-other`.

The `@theme static` block now provides all of these (`text-link` comes from `--text-color-link`).

### 3. Old name → new name, and every use

| Old                                     | New                                                    | Uses to change                                                                                                     |
| --------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `--mt-canvas`                           | `--color-canvas`                                       | none outside the token file                                                                                        |
| `--mt-base`                             | `--background-color-base` (shadcn `--card`)            | `components/charts.tsx:49, 104`: use `var(--card)`                                                                 |
| `--mt-recessed`                         | `--color-recessed`                                     | none                                                                                                               |
| `--mt-elevated`                         | `--color-elevated` (popovers move to `base`)           | none                                                                                                               |
| `--mt-hairline`                         | `--color-hairline` (shadcn `--accent` moves to `tint`) | none                                                                                                               |
| `--mt-line`                             | `--color-line`                                         | `test/tokens.test.ts`                                                                                              |
| `--mt-border-control`                   | `--color-line-control`                                 | `test/tokens.test.ts`                                                                                              |
| `--mt-text`                             | `--text-color-default`                                 | none                                                                                                               |
| `--mt-text-subtle`                      | `--text-color-subtle`                                  | none                                                                                                               |
| `--mt-accent`                           | `--color-brand`                                        | `styles.css` `::selection` and `accent-color`; `apps/site/src/styles/global.css` `accent-color`                    |
| `--mt-accent-hover`                     | `--color-brand-hover`                                  | `apps/site/src/components/ui/button.tsx:11`: use `hover:bg-brand-hover`                                            |
| `--mt-accent-fg`                        | `--color-brand-foreground`                             | none                                                                                                               |
| `--mt-accent-text` / `text-accent-text` | `--text-color-brand` / `text-brand`                    | `components/bottom-nav.tsx:23`, `apps/site/src/components/FeatureIcon.tsx:8`, `apps/site/src/pages/index.astro:73` |
| `--mt-link` / `text-link`               | `--text-color-link` / `text-link` (same class)         | none                                                                                                               |
| `--mt-success`                          | `--color-success` (solid) + `--text-color-success`     | `charts.tsx:80, 144`: use `var(--color-chart-income)`                                                              |
| `--mt-warning`                          | `--color-warning` + `--text-color-warning`             | none                                                                                                               |
| `--mt-danger`                           | `--color-danger` + `--text-color-danger`               | `charts.tsx:81, 103`: use `var(--color-chart-expense)`                                                             |
| `--mt-focus-ring`                       | `--color-focus`                                        | none                                                                                                               |
| `--mt-chart-1..7`                       | `--color-chart-1..6` (7 removed)                       | `charts.tsx:16`: `` `var(--chart-${series + 1})` ``                                                                |
| `--mt-chart-other`                      | `--color-chart-other`                                  | `charts.tsx:16`: `var(--color-chart-other)`                                                                        |
| `--color-*-tint` (color-mix)            | Kumo tint values                                       | `apps/site/src/components/ui/badge.tsx:10-11`: same class names, no change                                         |

Related code changes:

- **`apps/web/src/lib/shares.ts:17`:** `MAX_SLICES = 6`. Update the doc comment.
- **`components/charts.tsx:22-30, 66`:** keep 7 swatch shapes (6 series + "other") and index "other" with `SWATCH_SHAPES[slice.series ?? MAX_SLICES]`. Update the comment on line 14 ("series 7 and later").
- **`components/dashboard-view.tsx:133-134`:** these are data bars, not status. `bg-success` becomes `bg-chart-income` and `bg-destructive` becomes `bg-chart-expense`.
- **`components/money.tsx`:** no change. `text-success` now resolves to the AA text step, and `text-destructive` resolves to `text-danger`.

### 4. Raw colours and `dark:` colour classes

| File:line                                                                                               | Now                                                              | Becomes                                                                     |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `ui/dialog.tsx:30`, `ui/sheet.tsx:29`                                                                   | `bg-black/50` overlay                                            | `bg-recessed/80` (Kumo's veil)                                              |
| `ui/button.tsx:8`, `ui/badge.tsx:7`, `ui/input.tsx:13`, `ui/native-select.tsx:22`, `ui/checkbox.tsx:14` | `dark:aria-invalid:ring-destructive/40`                          | removed; `aria-invalid:ring-destructive/20` and the destructive border stay |
| `ui/button.tsx:16`                                                                                      | `bg-background … dark:bg-input/30 dark:hover:bg-input/50`        | `bg-control hover:bg-accent hover:text-accent-foreground`                   |
| `ui/button.tsx:18`                                                                                      | `dark:hover:bg-accent/50`                                        | removed                                                                     |
| `ui/input.tsx:11`, `ui/native-select.tsx:20`                                                            | `bg-transparent … dark:bg-input/30` (+ `dark:hover:bg-input/50`) | `bg-control`, `dark:` removed                                               |
| `ui/checkbox.tsx:14`                                                                                    | `dark:bg-input/30`, `dark:data-[state=checked]:bg-primary`       | `bg-control`; the checked rule already exists without `dark:`               |
| `ui/dropdown-menu.tsx:59`                                                                               | `focus:bg-destructive/10 dark:…/20`                              | `data-[variant=destructive]:focus:bg-danger-tint`                           |
| `ui/field.tsx:105`                                                                                      | `bg-primary/5 dark:…bg-primary/10`                               | `has-data-[state=checked]:bg-primary/10`                                    |
| `ui/field.tsx:133`                                                                                      | `[&>a:hover]:text-primary` (orange text, 2.5:1)                  | `[&>a:hover]:text-link`                                                     |
| `ui/badge.tsx:17`                                                                                       | `link: text-primary`                                             | `link: text-link`                                                           |

Stays as it is:

- `components/logo.tsx:16, 23` and `apps/site/src/components/Logo.astro:9-10` (`dark:hidden`/`dark:block` swap images, not colours);
- `ui/chart.tsx:9` (shadcn `THEMES`; we never use `theme`) and `ui/chart.tsx:62` (Recharts attribute selectors `[stroke='#ccc']`);
- `category-form.tsx:13` and `tags-panel.tsx:12` (`DEFAULT_COLOR`, a user-chosen data colour).

### 5. shadcn components (existing)

Every file keeps its marked accessibility deviations; only comment text that states a size changes.

| File                                                                                                      | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ui/card.tsx`                                                                                             | **Card:** takes `variant?: 'default' \| 'layer'` and renders `data-variant`. Base classes: `group/card flex flex-col gap-6 rounded-xl bg-card py-6 text-card-foreground shadow-xs ring ring-border`, replacing `border … shadow-sm`. Layer classes: `data-[variant=layer]:gap-0 data-[variant=layer]:overflow-hidden data-[variant=layer]:bg-elevated data-[variant=layer]:py-0 data-[variant=layer]:shadow-none data-[variant=layer]:ring-hairline`.<br>**CardHeader and CardFooter:** `group-data-[variant=layer]/card:px-4 group-data-[variant=layer]/card:py-3`.<br>**CardContent:** `group-data-[variant=layer]/card:rounded-xl group-data-[variant=layer]/card:bg-card group-data-[variant=layer]/card:p-4 group-data-[variant=layer]/card:ring group-data-[variant=layer]/card:ring-fill`.<br>Add a one-line comment above `Card` that describes the layer variant. |
| `ui/button.tsx`                                                                                           | **Sizes:**<br>- default `h-9 px-4 py-2 pointer-coarse:h-11 has-[>svg]:px-3`<br>- sm `h-8 … pointer-coarse:h-11`<br>- lg `h-10 … pointer-coarse:h-11`<br>- icon `size-9 pointer-coarse:size-11`<br>- icon-sm `size-8 pointer-coarse:size-11`<br>- icon-lg `size-10 pointer-coarse:size-11`<br>**Variants:**<br>- default hover `hover:bg-brand-hover`<br>- destructive: remove `focus-visible:ring-destructive/20`, so the blue ring stays<br>- outline and ghost as in section 4<br>**Comment:** "Deviation from shadcn: 44px on coarse pointers; the destructive variant keeps the blue focus ring (DESIGN.md, Controls)."                                                                                                                                                                                                                                                |
| `ui/input.tsx`                                                                                            | `h-9`, `bg-control`; keep `text-base md:text-sm`, the file button and the coarse 44px. Comment: "44px tall on coarse pointers".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `ui/native-select.tsx`                                                                                    | `h-9`, `data-[size=sm]:h-8`, `bg-control`; comment says 36px (sm 32px).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `ui/table.tsx`                                                                                            | **Container:** `relative w-full overflow-x-auto rounded-xl bg-card shadow-xs ring ring-border in-data-[slot=card]:rounded-none in-data-[slot=card]:bg-transparent in-data-[slot=card]:shadow-none in-data-[slot=card]:ring-0`.<br>**TableHeader:** `[&_tr]:border-b [&_tr]:hover:bg-transparent`.<br>**TableBody:** drop `[&_tr:last-child]:border-0`.<br>**TableRow:** `transition-colors even:bg-elevated hover:bg-muted has-aria-expanded:bg-muted data-[state=selected]:bg-fill`, with no `border-b`.<br>**TableHead:** `font-semibold`.<br>Paddings unchanged.                                                                                                                                                                                                                                                                                                        |
| `ui/sidebar.tsx`                                                                                          | **Line 226:** floating `border … shadow-sm` becomes `ring ring-sidebar-border shadow-xs`.<br>**Line 289:** inset `md:peer-data-[variant=inset]:shadow-sm` becomes `md:peer-data-[variant=inset]:bg-card md:peer-data-[variant=inset]:shadow-xs md:peer-data-[variant=inset]:ring md:peer-data-[variant=inset]:ring-border`. Inert until step 1 sets `variant="inset"`.<br>**Trigger (line 239):** 36px (`size-9`, coarse `size-11`); update the comment.<br>**Menu buttons:** already 36px.                                                                                                                                                                                                                                                                                                                                                                                |
| `ui/badge.tsx`                                                                                            | Add variants `info: 'bg-info-tint text-info'`, `success: 'bg-success-tint text-success'`, `warning: 'bg-warning-tint text-warning'`, `danger: 'bg-danger-tint text-danger'`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `ui/alert.tsx`                                                                                            | **Base:** `rounded-lg ring ring-border` instead of `border`.<br>**default:** `bg-card`.<br>**destructive:** `bg-danger-tint text-danger ring-0 *:data-[slot=alert-description]:text-current`.<br>**Add** `info`, `success`, `warning` the same way. No alpha on description text, so contrast holds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `ui/dialog.tsx`                                                                                           | Overlay as in section 4. Content: `bg-card ring ring-border shadow-lg` instead of `border bg-background shadow-lg`. Close button 36px (coarse 44px); update the comment.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `ui/sheet.tsx`                                                                                            | Overlay as in section 4. Content `bg-card` (side edges keep `border-l`/`border-r`/`border-t`, as single dividers). Close button 36px; update the comment.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `ui/dropdown-menu.tsx`                                                                                    | Both content blocks: `ring ring-border shadow-lg` instead of `border … shadow-md/lg`. Destructive item as in section 4.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `ui/skeleton.tsx`                                                                                         | `bg-fill` instead of `bg-accent` (tint is too faint on base).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `ui/progress.tsx`, `ui/tooltip.tsx`, `ui/separator.tsx`, `ui/label.tsx`, `ui/command.tsx`, `ui/chart.tsx` | No change. The tooltip stays inverted (`bg-foreground`); it is token-based.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `ui/checkbox.tsx`, `ui/field.tsx`                                                                         | Section 4 only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

App components:

- `routes/_app.tsx:94`: `max-md:size-10` becomes `max-md:size-9`.
- `components/bulk-actions.tsx:55`: `rounded-md border p-3` becomes `rounded-lg bg-card p-3 shadow-xs ring ring-border`.
- `components/dashboard-view.tsx`: every `<Card>` gets `variant="layer"`, so the variant is visible for review. `feat/dashboard-grid` rebuilds the layout later.
- Captions from `text-xs` to `text-caption`. Change only where the text is a caption: dates, second lines, hints, sidebar balances, "overdue". Files: `dashboard-view.tsx` (2), `recurring-panel.tsx` (5), `budget-view.tsx` (3), `transactions-table.tsx` (2), `accounts-table.tsx` (2), `payees-panel.tsx` (1), `app-sidebar.tsx` (1), `bottom-nav.tsx` (1). `command-palette.tsx` keeps `text-xs` (keyboard hint).

### 6. Contrast (WCAG 2.2 AA), computed for both modes

Computed with an oklch to sRGB conversion, with alpha tints composited over `base`. Light/dark ratios:

| Pair                                                       | Raw Kumo value         | Result                                                                                         | Fix                                                        | After                                                                                     |
| ---------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `text-subtle` on recessed / elevated / tint / fill (light) | neutral-500 #737373    | 4.21 / 4.47 / 4.34 / 3.76: **fail**                                                            | `oklch(51% 0 0)` #666                                      | 5.12 / 5.43 / 5.27 / 4.56                                                                 |
| `text-warning` on canvas and warning-tint (light)          | oklch(59.7% .144 57.5) | 4.03 / 4.01: **fail**                                                                          | `oklch(52% 0.14 57.5)`                                     | 5.55 canvas, 5.12 recessed, 4.57 fill                                                     |
| orange as text (light)                                     | #f6821f                | 2.49 on canvas: **fail**                                                                       | `text-brand` #b04a00                                       | 5.30 canvas, 4.89 recessed                                                                |
| placeholder on control                                     | 70.8% / 55.6%          | 2.59 / 3.79: **fail**                                                                          | placeholder = subtle                                       | 4.73 / 6.91                                                                               |
| white text on brand                                        | —                      | 2.58: **fail**                                                                                 | `brand-foreground` #1d0f03                                 | 7.25 (about 5.1 on brand-hover)                                                           |
| danger solid as text / under white text (light)            | red-500 #fb2c36        | 3.69 / 3.82: **fail**                                                                          | shadcn `destructive` = `text-danger`                       | red-700: 6.19 on canvas, white on it 6.42; dark red-400: 7.12, #1d0f03 on it 6.47         |
| input boundary                                             | `line` (10% black)     | 1.24: **fail**                                                                                 | `line-control`                                             | light #808080: 3.51 (recessed) to 3.95 (base); dark #737373: 3.19 (tint) to 4.35 (canvas) |
| focus indicator                                            | Kumo neutral 1.5px     | below the 2.4.11 area rule                                                                     | blue 3px                                                   | #2a5fe0 ≥ 4.37; #7ea2ff ≥ 6.12                                                            |
| progress fill vs base (light)                              | #f6821f                | 2.58                                                                                           | Chart Text Rule: the percent is printed (goals already do) | —                                                                                         |
| chart colours vs base (light)                              | see "Chart section"    | `chart-2` 1.80, `chart-5` 2.14, `chart-other` 1.62, `chart-warning` 2.07, `chart-neutral` 1.49 | Chart Text Rule (open question 1)                          | —                                                                                         |
| `chart-skeleton` vs base (dark)                            | #5C5C5C                | 2.87                                                                                           | decorative (loading)                                       | —                                                                                         |

These pass without changes (lowest value across canvas, base, elevated, recessed, tint and fill):

| Token               | Light  | Dark   |
| ------------------- | ------ | ------ |
| text-default        | ≥ 14.2 | ≥ 13.9 |
| link                | ≥ 7.0  | ≥ 5.7  |
| text-success        | ≥ 6.0  | ≥ 11.8 |
| text-danger         | ≥ 5.1  | ≥ 5.2  |
| text-subtle (dark)  | —      | ≥ 5.8  |
| text-brand (dark)   | —      | ≥ 5.9  |
| text-warning (dark) | —      | ≥ 6.3  |

Status text on its own tint: success 7.2, danger 5.9, info 8.1 (light); 13.6, 6.3, 6.6, 7.0 (dark).

Dark charts: every categorical and semantic colour is at least 4.34 on base (the lowest is `chart-4`).

### 7. shadcn components to add now (no feature use)

From `apps/web`:

```sh
pnpm dlx shadcn@latest add select switch tabs collapsible popover calendar toggle-group avatar scroll-area sonner --yes
```

Do not pass `--overwrite`. `calendar` depends on `button`, which must stay ours. The command also brings in `toggle`, a dependency of `toggle-group`.

After the command, check `git diff`:

- **Existing files:** none may change. Revert any change to `ui/button.tsx` or `src/styles.css`, since shadcn may add CSS variables to the file named in `components.json`.
- **`package.json`:** only shadcn's own dependencies may appear, such as `react-day-picker`, `sonner` and possibly `date-fns`. `radix-ui` is already there.
- **`next-themes`:** shadcn's `sonner.tsx` imports it. Remove the import and pass `theme="system"`; the CSS variables already follow `light-dark()`. Then remove `next-themes` from `package.json` and check `pnpm -F @mt/web why next-themes` is empty.

Then make each new file follow the rules. The colour-rules test fails until this is done.

- Apply the section 4 replacements to every `dark:` colour class and `bg-black/*`:
  - `dark:bg-input/30` and the like become `bg-control`;
  - delete `dark:aria-invalid:…`, `dark:data-[state=active]:…`, `dark:data-[state=unchecked]:…` and `dark:hover:…`.
- Controls get the density deviation, with a "Deviation from shadcn: … 44px on coarse pointers" comment:
  - Select trigger: `data-[size=default]:h-9 data-[size=sm]:h-8 pointer-coarse:h-11`, `bg-control`.
  - Toggle: `h-9 pointer-coarse:h-11` (sm `h-8`, lg `h-10`).
  - Tabs trigger: `pointer-coarse:min-h-11`.
- Popover content: `ring ring-border shadow-md` instead of `border`.
- Tabs:
  - list `bg-muted` (recessed);
  - active trigger `data-[state=active]:bg-card data-[state=active]:ring data-[state=active]:ring-hairline data-[state=active]:shadow-xs`.
- Switch:
  - unchecked track `bg-input` (3:1);
  - checked track `bg-primary`;
  - thumb `bg-control shadow-xs ring ring-border`, and `data-[state=checked]:bg-primary-foreground`. The thumb on orange is then 7.25:1; a light thumb would be 2.6:1.
  - Add an "Accessibility deviation" comment for this.
- Toggle: on state `data-[state=on]:bg-fill`.
- Avatar, scroll-area, collapsible and calendar: token fixes only. Calendar uses `buttonVariants`, so its day buttons get the new sizes. Leave its internals otherwise.

### 8. `apps/site` shares the token file (no new package)

- **`apps/site/src/styles/global.css`:**
  - Keep the imports (`tailwindcss`, `tw-animate-css`, fonts), then add `@import '../../../web/src/tokens.css';`.
  - Delete the duplicated `@custom-variant`, `:root` and `@theme inline` blocks.
  - Keep its own `@layer base`, with `accent-color: var(--color-brand)`.
  - Tailwind's Vite plugin resolves the relative import at build time.
- **`apps/site/src/components/ui/button.tsx:11`:** `hover:bg-brand-hover`. Also apply the default size `h-9` and remove `dark:` colour classes if any.
- **`apps/site/src/components/ui/card.tsx:28`:** `rounded-xl bg-card text-card-foreground shadow-xs ring ring-border`.
- **`apps/site/src/components/ui/badge.tsx`:** add `info` and `danger` like web. The existing `success`/`warning` keep their classes.
- **`FeatureIcon.tsx:8`, `index.astro:73`:** `text-brand`.
- **`HeroPreview.tsx:22`:** no change. It uses `font-mono` for amounts, which DESIGN.md forbids; that is out of scope here, so the ui-critic notes it for `feat/site-hero-footer`.
- **New `apps/site/turbo.json`:** turbo's cache must see changes to the shared file.

  ```json
  { "extends": ["//"], "tasks": { "build": { "inputs": ["$TURBO_DEFAULT$", "$TURBO_ROOT$/apps/web/src/tokens.css"] } } }
  ```

  Verify with `pnpm turbo run build --filter @mt/site --dry=json | grep tokens.css`.

## Steps

0. Create the branch:

   ```sh
   git fetch origin
   git switch -c feat/kumo-foundation origin/staging
   ```

   Then bring this plan file along.

1. **Commit "Add an axe contrast check to the web e2e suite"** (a baseline, so every later commit is checked).
   - Add `@axe-core/playwright` `^4.11.0` to `apps/web` devDependencies (same version as `apps/site`).
   - Add `apps/web/e2e/a11y.spec.ts` (see Tests). It must pass on the current tokens.
2. **Commit "Document the Kumo design tokens"**: the `DESIGN.md`, `PRODUCT.md` and `NOTICE.md` edits from section 1.
3. **Commit "Move the tokens to Kumo's semantic set"**, test first:
   - Write `apps/web/test/color.ts` and the new `apps/web/test/tokens.test.ts` (see Tests), and update the `toSlices` test to 6 slices. Run `pnpm -F @mt/web test` and watch them fail.
   - Create `apps/web/src/tokens.css` and slim `styles.css` (section 2).
   - Migrate every use in section 3, including `shares.ts` and `charts.tsx`.
   - Run the gate.
4. **Commit "Remove raw and dark: colour classes"**, test first:
   - Write `apps/web/test/colour-rules.test.ts` and watch it fail on the section 4 list.
   - Fix section 4.
5. **Commit "Kumo surfaces: rings, LayerCard, zebra tables"**, test first:
   - Add the Card variant tests to `test/components.test.tsx`.
   - Apply the section 5 surface changes (card, table, alert, badge, dialog, sheet, dropdown, skeleton, sidebar floating/inset, bulk-actions, dashboard `variant="layer"`).
6. **Commit "Kumo density: 36px controls and 13px captions"**: the section 5 sizes (button, input, native-select, sidebar trigger, dialog and sheet close, `_app.tsx`) and the `text-caption` changes. Run the e2e suite. Size changes are the likeliest to move layouts at 375px.
7. **Commit "Share the token file with the site"**: section 8, then run `pnpm -F @mt/site e2e` (it has axe).
8. **Commit "Add shadcn components for the dashboard work"**: section 7, one component at a time. After each one, run `pnpm -F @mt/web typecheck` and the colour-rules test.
9. **Designer polish and ui-critic pass:**
   - Fixes go in follow-up commits ("Polish …").
   - Each fix that changes a token updates `DESIGN.md` and `tokens.css` in the same commit, and the token test still passes.
10. **Gate before the PR:**

    ```sh
    pnpm format:check && pnpm typecheck && pnpm test
    pnpm format && pnpm format:check
    E2E_PORT=<free port> pnpm -F @mt/web e2e
    pnpm -F @mt/site e2e
    ```

    - Run `pnpm format` after typecheck because `astro check` touches `.astro` files.
    - Put `http://localhost:<port>` in `TRUSTED_ORIGINS` in `apps/api/.dev.vars`. That file is local only; do not commit it.
    - Open the PR against `staging`.

## Tests

**Unit (vitest, jsdom, `apps/web/test`).**

- **`test/color.ts` (new helper):**
  - parses `#rgb`, `#rrggbb`, `oklch(L% C H [/ A])` and `color-mix(in oklch, <color>, black N%)` (scale L and C by `1 - N`, keep the hue);
  - converts oklch to linear sRGB (OKLab matrices), clamped;
  - composites alpha over a given background in gamma space;
  - computes WCAG relative luminance and contrast;
  - provides `token(css, name, mode)`, which reads `--<name>: light-dark(a, b)` (splitting at the top-level comma) or a single value.
- **`test/tokens.test.ts` (rewrite).** Read `src/tokens.css`. For each mode:
  - `text-default`, `-subtle`, `-placeholder`, `-link`, `-info`, `-success`, `-danger` and `-warning` reach ≥ 4.5 on canvas, base, elevated, recessed, tint and fill. `text-brand` reaches ≥ 4.5 on canvas, base, elevated, recessed and tint.
  - Each status text reaches ≥ 4.5 on its own tint, composited over base.
  - `brand-foreground` reaches ≥ 4.5 on `brand` and `brand-hover`. `--destructive-foreground` reaches ≥ 4.5 on `text-danger`.
  - `line-control` reaches ≥ 3 on canvas, base, elevated, recessed, tint and control. `focus` reaches ≥ 3 on canvas, base, elevated, recessed and tint.
  - Every `chart-*` token (categorical and semantic) reaches ≥ 3 on base, except an explicit, named list:
    - light: `chart-2`, `chart-5`, `chart-other`, `chart-warning`, `chart-neutral`, `chart-disabled`, `chart-skeleton`;
    - dark: `chart-skeleton`.
    - The test also asserts that each listed token really is below 3, so the list cannot go stale.
  - Mapping and guards:
    - `--input: var(--color-line-control)`, `--border: var(--color-line)`, `--ring: var(--color-focus)`, `--primary: var(--color-brand)`, `--destructive: var(--text-color-danger)`;
    - no `--color-base:` (the `text-base` clash);
    - `@theme static` is present;
    - no `--mt-` in `tokens.css` or `styles.css`.
- **`test/colour-rules.test.ts` (new).** Scans `apps/web/src/**/*.tsx` and `apps/site/src/**/*.{tsx,astro}` and fails with file:line on:
  1. palette classes: `\b(?:bg|text|border|ring|outline|fill|stroke|from|via|to|shadow|accent|caret|decoration|divide|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(?:-\d{2,3})?\b`;
  2. `dark:` colour classes: `\bdark:(?:[\w\-\[\]=&>*()]+:)*(?:bg|text|border|ring|outline|fill|stroke|from|via|to|shadow|accent|caret|decoration|divide|placeholder)-`;
  3. `--mt-` or `accent-text`;
  4. hex colours in web TSX (`#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b`) outside the allow-list `ui/chart.tsx`, `category-form.tsx`, `tags-panel.tsx`.
- **`test/lib.test.ts`:** "groups the seventh and later categories into Other". 9 rows of `'10'` give 7 slices; `slices[6]` is `{ label: 'Other', amount: '30', series: null }`.
- **`test/components.test.tsx`:**
  - `<Card>` renders `data-variant="default"`;
  - `<Card variant="layer">` with header and content renders `data-variant="layer"`, and its content still has `data-slot="card-content"`;
  - `Badge variant="success"` renders `data-variant="success"`.
- No other unit test asserts class names (checked), so the rest are unaffected.

**E2E (Playwright, `apps/web/e2e`).**

- No spec selects by class. `theme.spec.ts` reads the computed `borderTopColor` of the login email field against the page. Controls keep a real border (`border-input`), so it stays valid and now checks `line-control`.
- **New `a11y.spec.ts`.** For `light` and `dark` (`page.emulateMedia({ colorScheme })`), run `AxeBuilder.withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa'])` and expect no violations on:
  - `/login`, which is empty, and the same page with a failed sign-in shown, as the error state;
  - after `signUp()`: `/dashboard` empty (no accounts);
  - after `addAccount()` and `addTransaction()` from `e2e/helpers.ts`: `/dashboard`, `/transactions` and `/accounts`;
  - the New transaction dialog open.
- Run at desktop and at a 375px viewport; `test.use({ viewport })` in a second `describe`.
- The whole existing suite must stay green. It covers dialogs, row menus, filters, bulk actions and the shell at the new sizes.

**Visual check list for the ui-critic** (phone 375px and desktop 1280px, light and dark):

- Routes:
  - `/login`, `/forgot-password`, `/reset-password`;
  - `/dashboard` (empty and with data: LayerCards, trend chart, donut with more than 6 categories so "Other" appears);
  - `/accounts`, `/transactions` (with filter chips, a bulk selection and the empty state), `/budget`, `/categories`, `/payees`, `/tags`, `/goals` (progress), `/recurring` (overdue caption), `/data`, `/settings`;
  - not found (`/anything`) and the route error (go offline, then navigate).
- Overlays: New transaction dialog, Filters dialog, a ConfirmDialog, a row "…" menu, the command palette, a FormDialog as a bottom sheet on the phone, and the sidebar expanded, collapsed and as a mobile sheet.
- Site: the home page.
- Check:
  - no sideways scroll at 375px;
  - zebra rows visible in both modes;
  - the dialog veil separates the dialog in light mode;
  - the blue focus ring is visible on every control, including destructive buttons;
  - orange appears only on the one primary action, progress and the selected state;
  - captions at 13px do not truncate amounts;
  - the chart legend and table match the chart;
  - axe reports no contrast violations;
  - compare the layout (not colours) with moneymatter.app/dashboard.

## Data and money

- No schema, migration, API or ledger change. Nothing writes to D1 or goes through `LedgerDO`.
- Money stays TEXT decimals and big.js:
  - `Money` and `formatMoney` are untouched; only the colour tokens behind `text-success` and `text-destructive` change.
  - `toSlices` still sums with big.js; only `MAX_SLICES` changes (7 to 6).
  - Charts keep `Number()` for geometry only; tooltips and tables print the original strings.

## Risks

- **`text-base` loses its size** if someone adds `--color-base`. The token test guards against it, and inputs on a phone would show iOS zoom.
- **A chart colour is missing at runtime** if `@theme static` is dropped. Charts would render black. The token test checks for `static`, and the ui-critic sees the dashboard.
- **`shadcn add` overwrites our files or adds `next-themes`.** The `git diff` check in section 7 catches this, and typecheck fails on a missing `next-themes`.
- **The cross-app CSS import breaks the site build** (path or Vite `fs.allow`). `pnpm -F @mt/site build` and the site e2e catch it. The turbo `inputs` keep the cache honest.
- **The dark theme gets much darker** (canvas about #030303 instead of the warm #121110), and light zebra rows (#fff and #f8f8f8) may be too faint. The ui-critic judges this. The fallback is `even:bg-recessed/60`, a one-line change, recorded in DESIGN.md.
- **The light dialog veil** (`recessed/80`) may separate dialogs too weakly. The ui-critic judges this; the fallback is `bg-contrast/40`.
- **36px controls and 13px captions shift layouts.** The existing e2e suite plus the 375px axe run catch it, and the ui-critic does a visual pass.
- **Light-mode chart colours below 3:1:** accepted under the Chart Text Rule (open question 1). If the owner prefers darker steps, only `tokens.css`, the exempt list in the test and DESIGN.md change.

## Acceptance

- [ ] Branch `feat/kumo-foundation` from `origin/staging`; PR targets `staging`.
- [ ] DESIGN.md has the token table, the chart palettes (categorical, semantic, sequential, when to use each, contrast note), density, Ring Over Border, LayerCard, zebra tables, Motion, the No Raw Colour, Text Step and Chart Text rules. PRODUCT.md:39 reads "Kumo neutral surfaces" and "#f6821f".
- [ ] NOTICE.md has the Kumo section with the full MIT text and "Copyright (c) 2026 Cloudflare, Inc.".
- [ ] `apps/web/src/tokens.css` exists and is imported by `apps/web/src/styles.css` and `apps/site/src/styles/global.css`. Neither app defines colour tokens anywhere else.
- [ ] Every shadcn variable (`--background`, `--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--accent`, `--border`, `--input`, `--ring`, `--destructive`, `--chart-1..6`, `--sidebar-*`) points at a token.
- [ ] `grep -rnE -- '--mt-|accent-text' apps/web/src apps/site/src` returns nothing.
- [ ] The palette and `dark:` colour greps from `test/colour-rules.test.ts` return nothing in `apps/web/src` and `apps/site/src`. Only the logo's `dark:hidden`/`dark:block` remain.
- [ ] `package.json` files gain only `@axe-core/playwright` (web dev) and shadcn's own dependencies (`react-day-picker`, `sonner`, possibly `date-fns`). No `@cloudflare/kumo`, no `next-themes`, no other UI or chart library.
- [ ] The marked accessibility deviations are still present in `button`, `input`, `native-select`, `checkbox`, `dialog`, `sheet`, `sidebar` and `progress` (texts updated to the new sizes), plus the new ones in `switch` and the controls added in section 7.
- [ ] `select`, `switch`, `tabs`, `collapsible`, `popover`, `calendar`, `toggle-group` (+ `toggle`), `avatar`, `scroll-area` and `sonner` exist in `apps/web/src/components/ui` and are not imported by any feature code.
- [ ] Dashboard cards render as LayerCards; tables show zebra rows; controls are 36px on desktop and 44px with `pointer: coarse`.
- [ ] `pnpm format:check && pnpm typecheck && pnpm test` pass; `pnpm -F @mt/web e2e` (own `E2E_PORT`) and `pnpm -F @mt/site e2e` pass, including the new axe spec in both modes.
- [ ] ui-critic signs off on the check list above.

## Open questions for the owner (with recommendations)

1. **Light-mode chart colours below 3:1.** These are on a white card: `#F5B647` 1.8, `#50C3B6` 2.1, `#CBCBCB` 1.6, `#F8A054` 2.1 and `#B9D6FF` 1.5. Dark mode is fine.
   - **Recommended: keep Kumo's exact values.** Every chart already has a table or list with the same figures, slices are separated by a stroke, and swatches differ in shape. WCAG 1.4.11 does not require 3:1 for marks the reader does not need, and the test pins the exempt list.
   - Alternative: darker light-mode steps of the same hues, about 3.2:1: `#B88935`, `#419E93`, `#909090`, `#C68043`, `#7E92AD`. This is a five-line change.
2. **"14px base, 13px small".** I read this as: body 14px through Tailwind's `text-sm` (as now), plus a new 13px `text-caption` for captions.
   - **Recommended: yes.** We should not redefine `text-base` as 14px the way Kumo does, because iOS would zoom into inputs and every shadcn component would shrink to 13px.
3. **Card corner radius.** Kumo cards use 0.5rem; ours use 0.75rem.
   - **Recommended: keep 0.75rem in this step,** so screens are not reshaped twice. The ui-critic can raise it with the dashboard grid.
