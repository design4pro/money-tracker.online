---
name: money-tracker.online
description: A calm, precise personal finance app. The numbers lead; everything else stays out of their way.
colors:
  canvas: 'light-dark(#fffefd, #121110)'
  base: 'light-dark(#ffffff, #181716)'
  recessed: 'light-dark(#f6f4f1, #0d0c0b)'
  elevated: 'light-dark(#ffffff, #1f1d1b)'
  hairline: 'light-dark(#e6e3de, #2b2825)'
  line: 'light-dark(#d3cfc8, #3a3631)'
  border-control: 'light-dark(#8a847b, #77706a)'
  text: 'light-dark(#1d1b18, #f3f1ee)'
  text-subtle: 'light-dark(#6a655d, #a39d94)'
  accent: 'light-dark(#e56a07, #f6821f)'
  accent-hover: 'light-dark(#cc5c00, #ff9640)'
  accent-fg: '#1d0f03'
  accent-text: 'light-dark(#b04a00, #ff9a45)'
  link: 'light-dark(#2a5fe0, #7ea2ff)'
  success: 'light-dark(#0f7a4a, #4cc38a)'
  warning: 'light-dark(#8f4e00, #f0a43c)'
  danger: 'light-dark(#c42b1c, #ff6b5c)'
  focus-ring: 'light-dark(#2a5fe0, #7ea2ff)'
  chart-1: 'light-dark(#e56a07, #f6821f)'
  chart-2: 'light-dark(#2a5fe0, #5b8cff)'
  chart-3: 'light-dark(#0b7f5a, #3fc28f)'
  chart-4: 'light-dark(#7b3fb0, #d9a6ff)'
  chart-5: 'light-dark(#b0206a, #ff7aa8)'
  chart-6: 'light-dark(#0a86a8, #59d0ee)'
  chart-7: 'light-dark(#8a6a00, #e6c34a)'
  chart-other: 'light-dark(#6a655d, #a39d94)'
typography:
  page-title:
    fontFamily: 'Sora Variable, Inter Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '1.5rem'
    fontWeight: 600
    lineHeight: 1.33
    letterSpacing: '-0.03em'
  section-title:
    fontFamily: 'Sora Variable, Inter Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '1.125rem'
    fontWeight: 600
    lineHeight: 1.55
    letterSpacing: '-0.02em'
  card-title:
    fontFamily: 'Sora Variable, Inter Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '1rem'
    fontWeight: 600
    lineHeight: 1
    letterSpacing: '-0.02em'
  kpi-value:
    fontFamily: 'Inter Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: 'clamp(1.125rem, 8cqi, 1.75rem)'
    fontWeight: 600
    lineHeight: 1.25
    fontFeature: 'tnum'
  body:
    fontFamily: 'Inter Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '0.875rem'
    fontWeight: 400
    lineHeight: 1.43
  money:
    fontFamily: 'Inter Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: 'inherit'
    fontWeight: 400
    fontFeature: 'tnum'
  label:
    fontFamily: 'Inter Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '0.875rem'
    fontWeight: 500
    lineHeight: 1
  caption:
    fontFamily: 'Inter Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '0.75rem'
    fontWeight: 400
    lineHeight: 1.33
  code:
    fontFamily: 'JetBrains Mono Variable, ui-monospace, monospace'
    fontSize: '0.8125rem'
    fontWeight: 400
rounded:
  sm: '0.25rem'
  md: '0.5rem'
  lg: '0.75rem'
  xl: '0.75rem'
  full: '9999px'
spacing:
  page-x-mobile: '1rem'
  page-x-desktop: '2rem'
  page-max: '72rem'
  stack: '1.5rem'
  field-gap: '1rem'
  control: '2.5rem'
  control-sm: '2.25rem'
  touch: '2.75rem'
components:
  button-primary:
    backgroundColor: '{colors.accent}'
    textColor: '{colors.accent-fg}'
    rounded: '{rounded.md}'
    height: '{spacing.control}'
    padding: '0 1rem'
  button-outline:
    backgroundColor: '{colors.canvas}'
    textColor: '{colors.text}'
    rounded: '{rounded.md}'
    height: '{spacing.control}'
    padding: '0 1rem'
  button-ghost:
    textColor: '{colors.text}'
    rounded: '{rounded.md}'
    height: '{spacing.control}'
  button-destructive:
    backgroundColor: '{colors.danger}'
    rounded: '{rounded.md}'
    height: '{spacing.control}'
  input:
    backgroundColor: '{colors.canvas}'
    textColor: '{colors.text}'
    rounded: '{rounded.md}'
    height: '{spacing.control}'
    padding: '0 0.75rem'
  card:
    backgroundColor: '{colors.base}'
    textColor: '{colors.text}'
    rounded: '{rounded.xl}'
    padding: '1.5rem'
  filter-chip:
    backgroundColor: '{colors.recessed}'
    textColor: '{colors.text}'
    rounded: '{rounded.full}'
    height: '{spacing.control-sm}'
  progress:
    backgroundColor: '{colors.accent}'
    rounded: '{rounded.full}'
    height: '0.5rem'
  sidebar:
    backgroundColor: '{colors.recessed}'
    textColor: '{colors.text}'
---

# Design System: money-tracker.online

## Overview

**Creative North Star: "The Quiet Ledger"**

The app is a ledger you can trust at a glance. Surfaces are warm off-whites (or warm near-blacks in dark mode), lines are thin, and colour is rare. Orange appears where the user acts, never as decoration. Numbers carry the screen: they line up in columns, they always show their sign, and they look the same everywhere.

Density is medium. A month of transactions fits on a laptop screen without feeling packed, and on a phone each row becomes a two-line list item. Motion is short and functional: a dialog fades in, a progress bar sweeps across the top while a page loads, and nothing moves for its own sake.

The source of truth for tokens is `apps/web/src/styles.css`. Each colour is one `light-dark()` declaration, so light and dark mode never drift apart. Components use the shadcn names (`primary`, `muted-foreground`, `border`, `input`, `ring`), never raw colours.

**Key Characteristics:**

- Warm neutral surfaces with one orange accent.
- Sora headings, Inter for everything else, tabular figures for money.
- Flat, hairline-bordered surfaces; cards only where they group things.
- One primary action per screen.
- The same page shape everywhere: title, toolbar, list.

## Colors

Warm, paper-like neutrals with a single orange accent and three status colours.

### Primary

- **Ledger Orange** (`accent`): the one primary action on a screen (the header's "New transaction"), the selected state, the progress bar and the goal bars. Its text colour is the dark `accent-fg`, which keeps 4.5:1 on orange in both modes.
- **Deep Orange Text** (`accent-text`): orange used as text, such as a highlighted word. It is darker than `accent` so it passes contrast on the canvas.

### Secondary

- **Link Blue** (`link`): inline links and the focus ring (`focus-ring` uses the same value). Blue is kept for "this goes somewhere" and "this has focus", so the orange stays for actions.

### Neutral

- **Canvas** (`canvas`): the page background.
- **Base** (`base`): cards and table surfaces.
- **Recessed** (`recessed`): the sidebar, muted fills, secondary buttons and filter chips.
- **Elevated** (`elevated`): menus and popovers.
- **Hairline** (`hairline`): hover and active fills.
- **Line** (`line`): decorative borders such as card edges and table rows.
- **Control Border** (`border-control`): the border of inputs, selects, checkboxes and outline buttons. It reaches 3:1 against canvas, base and recessed (`test/tokens.test.ts` checks this).
- **Ink** (`text`) and **Subtle Ink** (`text-subtle`): body text and secondary text.

### Status

- **Success** (`success`): income and positive changes.
- **Danger** (`danger`): negative balances, negative changes, overdue dates and destructive actions.
- **Warning** (`warning`): notices that need attention but are not errors.
- Tints (`success-tint`, `warning-tint`, `danger-tint`, `info-tint`) are 12% of the status colour over the canvas, for pills and banners.

### Chart

`chart-1` to `chart-7` are categorical colours in a fixed order. The 8th series and later are grouped as "Other" in `chart-other`.

Charts are drawn with shadcn Chart (`components/ui/chart.tsx`, Recharts). Plot values are numbers only for drawing; every figure a reader sees (tooltip, legend, the table beside the chart) comes from the original decimal string through `formatMoney`. Each chart has a table or list with the same figures, so nothing rests on the chart alone.

### Named Rules

**The Orange Means Act Rule.** Orange marks what the user can do next. It is never a background for a section, a heading colour or a decoration.

**The Sign Before Colour Rule.** Money is coloured only to repeat what its sign already says. A reader who cannot see colour gets the same meaning.

## Typography

**Display Font:** Sora Variable (with Inter, then system sans)
**Body Font:** Inter Variable (with system sans)
**Code Font:** JetBrains Mono Variable (code and identifiers only)

**Character:** Sora gives headings a slightly geometric, friendly voice; Inter keeps text and numbers plain and very readable.

### Hierarchy

- **Page title** (Sora 600, 1.5rem, tracking −0.03em): one `h1` per page, at the top left.
- **Section title** (Sora 600, 1.125rem, tracking −0.02em): `h2` inside a page, and dialog titles.
- **Card title** (Sora 600, 1rem): the title of a card. Every heading, card titles included, uses Sora; a global rule in `styles.css` applies it to `h1`, `h2`, `h3` and `[data-slot='card-title']`.
- **Body** (Inter 400, 0.875rem): table cells, paragraphs and form text. Inputs use 1rem below 768px so iOS does not zoom.
- **Label** (Inter 500, 0.875rem): form labels and button text.
- **Caption** (Inter 400, 0.75rem, `text-subtle`): the second line of a list row, hints and meta text.
- **KPI value** (Inter 600, `clamp(1.125rem, 8cqi, 1.75rem)`, tabular): the big number on a dashboard card. It scales with its card (a container query unit), so it always fits on one line.

### Named Rules

**The Tabular Money Rule.** Money uses Inter with tabular figures (`tabular-nums`), never the mono font. Digits then line up in columns and still look like the rest of the text.

**The One Scale Rule.** Use only the sizes above. A new heading size or a heading in another family is a bug.

## Layout

**Page shape.** Every app page has the same shape, top to bottom:

1. A header row: the page title on the left, page-level controls on the right (month switcher, "Show trash"). It wraps on narrow screens.
2. A toolbar: the page's "Add …" button (outline style), then secondary actions such as "Filters" or "Transfer", then the active filter chips.
3. The list or table.

The content column is at most 72rem wide, with 1rem side padding below 768px and 2rem above.

**Grids.** Grid tracks that hold text use `minmax(0, 1fr)`, and grid or flex children that hold long text get `min-w-0`. Without these, a long name or a nowrap amount widens the whole page and it scrolls sideways.

**Tables and lists.** Tables sit in a `@container` wrapper and respond to its width, not the window's:

- Text columns (name, description, category) take the free width and truncate with an ellipsis. The full text goes in a `title`.
- Number columns have a fixed width, align right, and never wrap. Typical widths: an amount 9 to 11rem, a short number 7rem, the actions column 5.5rem.
- Tables use `table-fixed`, so the fixed widths hold.
- Below a 48rem container (`@max-3xl`) a table becomes a list. Each row is a grid with two lines: the main text and the amount on the first line, the details in caption style on the second. Every cell gets an explicit column and row; automatic placement puts cells in the wrong place. The header row is hidden, and labels that the header gave (such as "In", "Out" or "Spent") are shown inline.
- Less important columns hide first at narrower containers (`@max-4xl`, `@max-2xl`, `@max-xl`, `@max-md`).

**Controls.** Inputs, selects and buttons are 40px tall (small buttons 36px). On a touch screen (`pointer: coarse`) every control and row action grows to 44px.

**Reference widths.** Check every screen at 375px and 1280px, in light and dark mode.

### Named Rules

**The No Sideways Scroll Rule.** At 375px the page never scrolls sideways. If something does not fit, it truncates, wraps, or moves to the list layout.

**The List First Rule.** A page opens with its data. Forms for adding live in a dialog, and filters live behind a "Filters" button. Do not put a form above the list.

Transactions, Accounts and Budget follow this rule. Categories, Payees, Tags, Goals and Recurring still show their add form in a card above the list and should move to the same pattern. Settings and Import and export are form pages by nature, so their forms stay on the page.

## Elevation & Depth

The system is flat. Depth comes from tone: the recessed sidebar, the canvas page, base-colour cards and elevated menus. Borders are hairlines. Shadows are the small shadcn defaults and only appear on cards (`shadow-sm`), outline controls (`shadow-xs`) and floating layers (dialogs, sheets, menus).

### Named Rules

**The Tone Over Shadow Rule.** To separate a surface, change its tone or add a hairline. Do not add a larger shadow.

## Shapes

Corners are gently rounded: controls 0.5rem, cards and dialogs 0.75rem, small parts such as checkboxes 0.25rem. Filter chips, badges and progress bars are fully round. Mobile sheets round only their top corners.

## Components

### Buttons

- **Shape:** gently rounded (0.5rem), 40px tall, 44px on touch screens.
- **Primary (orange):** one per screen. In the app shell that is the header's "New transaction". Dialogs have their own primary: the submit button, and only that one. Other actions in a dialog are outline, such as "Save split" inside the Edit transaction dialog.
- **Outline:** a page's own "Add …" button and other main toolbar actions. The border uses `border-control`.
- **Secondary / Ghost:** less important actions and links styled as buttons ("Show trash", "Clear all").
- **Destructive:** only inside a confirmation dialog, never directly in a row.
- **Focus:** a 3px ring in `focus-ring` blue on every control. Elements without their own ring get a 2px outline offset by 2px.

### Row actions

Every row that has actions uses `RowActions` (`components/row-actions.tsx`): one icon button for the most common action (Edit, or Record for a recurring payment), then a "…" menu with the rest. Destructive items come last, after a separator, in the danger colour.

- Accessible names: the icon button is "Edit account Savings"; the menu button is "More actions for account Savings"; menu items are named by their label.
- With `collapse`, the icon button hides in the list layout (below a 48rem container) and its action appears first in the menu. Use this when the row is short of space.
- Focus: when the menu is dismissed, focus goes back to the "…" button. When a menu item opens a dialog, focus moves into the dialog, and when the dialog closes it goes back to the "…" button.
- Every delete opens a `ConfirmDialog` that names the item ("Delete payee Shop?") and says what happens to related data. There are no "click twice to confirm" buttons.
- If the delete fails, the dialog stays open and shows the error inside it (`error` prop). The page behind a dialog is hidden from screen readers, so an error there would go unseen.

### Form dialogs

`FormDialog` (`components/form-dialog.tsx`) holds every "Add …" and "Edit …" form. It is a centred dialog on desktop (`wide` for long forms) and a bottom sheet on phones. The submit button is the dialog's primary; "Cancel" is outline.

- **Focus:** it moves to the first field when the dialog opens. When the dialog closes, it goes back to what opened it: the button, or for a row menu item, the row's "…" button. `useReturnFocus` (`hooks/use-return-focus.ts`) does this for `FormDialog` and `ConfirmDialog`. It notes the opener itself, because forms inside the dialog move focus on their own.
- If the opener is gone by then (say, the row was deleted), focus goes to `returnFocus`, when the dialog names one.

- A form in a dialog uses at most three columns side by side, so dates and account names stay readable.
- **New transaction** is one dialog for the whole app (`NewTransactionProvider` in `components/new-transaction-dialog.tsx`). The header's "New transaction" opens it on any page, without leaving the page. The Transactions page's "Add transaction" opens the same dialog.
- It opens on the Amount field. On the Transactions page of one account, the account is already chosen. Saving reloads the page behind it.

### Filters

A page that can filter its list has an outline "Filters" button with a count badge. It opens the filter form in a `FormDialog`. Active filters show as chips after the toolbar buttons ("Account: Savings", "From 2 Dec 2026"); each chip removes its filter, and "Clear all" appears when there are two or more. The empty state says "No transactions match these filters." instead of "No transactions yet."

### Money

`Money` (`components/money.tsx`) is the only way to show an amount. It formats through `formatMoney` in `lib/format.ts`:

- **Format:** the ISO code, a no-break space, then the figure, grouped in thousands with a decimal point: "PLN 1,234.56". The same rule for every currency, so mixed currencies line up.
- **Minus:** a true minus sign (U+2212, "−"), not a hyphen.
- **Flows** (`flow="in"` or `"out"`): income is "+PLN 50.00" in the success colour; an expense is "−PLN 50.00" in the body colour. Spending is normal, so it is not shown in red.
- **Changes** (`change`): a difference such as a month's net result. Always signed; positive in success, negative in danger.
- **Levels** (no prop): a balance or a total. Plain; danger only when below zero.
- Amounts never wrap and always use tabular figures. In tables they align right.
- Money is a decimal string from the API. It is never turned into a JS number; `Intl.NumberFormat` formats the string directly.
- **Rounding:** the amount is rounded with big.js to the currency's decimals (2 for USD, 3 for KWD, 0 for JPY) before the sign is chosen. So −0.004 USD shows as "USD 0.00", never as a negative zero. Codes Intl does not know keep every decimal.
- **Bad input:** a value that is not a decimal shows as "—".

### Dates, percents and counts

- **Date:** "2 Dec 2026" (`formatDate`). Wrap it in `<time dateTime="2026-12-02">`.
- **Date and time:** "2 Dec 2026, 14:05" (`formatDateTime`), in the reader's time zone.
- **Percent:** "99.8%", at most one decimal (`formatPercent`). A share that is not zero but rounds to zero shows as "<0.1%".
- **Count:** grouped, "1,204" (`formatCount`).
- All of these use one locale, `DISPLAY_LOCALE = 'en-GB'` in `lib/format.ts`. Changing that constant changes every figure in the app.

### Cards

A card groups things that belong together and stand apart from the rest of the page: dashboard KPIs and charts, a settings section, a goal. A page's main list does not sit in a card; it sits on the canvas under the toolbar. Do not put a card inside a card.

### Inputs and native controls

- Inputs and selects: 40px (44px on touch), `border-control` border, transparent background (a light tint in dark mode), blue focus ring.
- A select whose chosen value is too long ends in an ellipsis instead of cutting a letter.
- Checkboxes use the shadcn `Checkbox`. File inputs style their button with the control border. Any remaining native checkbox, radio or `progress` takes `accent-color: accent`.
- Progress bars use the shadcn `Progress`: an 8px round track in 20% orange with an orange fill. Give it an `aria-label` and an `aria-valuetext` such as "45%".

### Navigation

- **Sidebar** (desktop): shadcn `Sidebar` on the recessed surface. The current page uses the hairline fill. Account balances in the sidebar truncate the name and keep the amount whole.
- **Bottom navigation** (below 768px): four main destinations, each at least 48px tall, above the safe area. The current page is bold in `accent-text`.
- **Header:** sticky, translucent canvas with a hairline under it. It holds the sidebar toggle, the search (Command palette) and "New transaction", which shortens to its icon below 768px.

### Page states

- **Loading:** a 2px orange bar sweeps across the top edge while a page loads (`RouteProgress`), with a screen-reader status. With reduced motion it stays still and pulses.
- **Error:** `RouteError` renders inside the app shell, so the navigation still works. It says what failed in plain words and offers "Try again", which reloads only that page's data, and a link to the dashboard. If the shell's own data fails to load, the shell still renders, without the accounts list. Outside the shell (sign-in pages, the root), the error gets the page padding itself.
- **Not found:** `NotFound` renders inside the shell, with a link back to the dashboard.
- Buttons on error and not-found pages are outline, so the header's "New transaction" stays the only primary.
- **Empty:** a page shows one empty message, never two. Transactions without any account shows only "Add an account first…", not the empty list as well.
- One sentence says what is missing and, when there is one, links to the next step ("Add an account first").

## Do's and Don'ts

### Do:

- **Do** show every amount through `Money`, and every date through `formatDate` or `formatDateTime`.
- **Do** keep one orange primary per screen; make a page's "Add …" button outline.
- **Do** give number columns a fixed width and right alignment, and let text columns truncate.
- **Do** switch tables to the two-line list below a 48rem container. There, column names ("Assigned", "Left") are regular weight and muted in every row, the total row too. A total row keeps the width of the "…" column, so its figures line up with the rows above.
- **Do** put add and edit forms in a `FormDialog`, and confirm every delete in a `ConfirmDialog`.
- **Do** use `RowActions` for row actions: one icon button plus a "…" menu.
- **Do** check every changed screen at 375px and 1280px, in light and dark mode.

### Don't:

- **Don't** use JetBrains Mono for money; it is for code only.
- **Don't** use a hyphen for minus, or show a sign only through colour.
- **Don't** put a form above a list, or a card inside a card.
- **Don't** put a destructive button straight in a row.
- **Don't** let anything scroll the page sideways at 375px.
- **Don't** add new colours, font sizes or shadows outside this file; add the token here and in `styles.css` first.
