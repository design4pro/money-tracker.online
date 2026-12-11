import type { PreferencesDto } from '@mt/shared/preferences';

export type DashboardWidgetId =
  | 'net-worth'
  | 'latest-transactions'
  | 'cash-flow'
  | 'expenses-structure'
  | 'categories-watchlist'
  | 'recurring'
  | 'budget'
  | 'goals'
  | 'credit-utilization'
  | 'fire'
  | 'balance-trend'
  | 'trackers'
  | 'assets-liabilities';

/** Every dashboard widget in the default order, with the title its card shows. */
export const DASHBOARD_WIDGETS: { id: DashboardWidgetId; title: string }[] = [
  { id: 'net-worth', title: 'Net worth' },
  { id: 'latest-transactions', title: 'Latest transactions' },
  { id: 'cash-flow', title: 'Cash flow' },
  { id: 'expenses-structure', title: 'Expenses structure' },
  { id: 'categories-watchlist', title: 'Categories watchlist' },
  { id: 'recurring', title: 'Recurring' },
  { id: 'budget', title: 'Budget' },
  { id: 'goals', title: 'Goals' },
  { id: 'credit-utilization', title: 'Credit utilization' },
  { id: 'fire', title: 'FIRE progress' },
  { id: 'balance-trend', title: 'Balance trend' },
  { id: 'trackers', title: 'Trackers' },
  { id: 'assets-liabilities', title: 'Assets and liabilities' },
];

/** One widget of a resolved layout: the layout lists every widget, in the order it shows, and whether it shows. */
export type ResolvedWidget = { id: DashboardWidgetId; visible: boolean };
export type ResolvedLayout = ResolvedWidget[];

const KNOWN = new Set<string>(DASHBOARD_WIDGETS.map(({ id }) => id));

/**
 * The stored preference as a full list of the widgets this client knows. Ids it does not know are dropped and a
 * repeated id counts once; a known widget missing from `order` follows at the end, in default order and on; a hidden
 * id hides its widget whether or not `order` lists it. `null` is the default layout.
 */
export function resolveLayout(stored: PreferencesDto['dashboardLayout']): ResolvedLayout {
  const hidden = new Set(stored?.hidden ?? []);
  const seen = new Set<string>();
  const ordered: DashboardWidgetId[] = [];
  for (const id of [...(stored?.order ?? []), ...DASHBOARD_WIDGETS.map((widget) => widget.id)]) {
    if (!KNOWN.has(id) || seen.has(id)) continue;
    seen.add(id);
    ordered.push(id as DashboardWidgetId);
  }
  return ordered.map((id) => ({ id, visible: !hidden.has(id) }));
}

/** The preference to store for a layout: the complete order and the ids turned off. */
export function toPreference(layout: ResolvedLayout): { order: string[]; hidden: string[] } {
  return {
    order: layout.map(({ id }) => id),
    hidden: layout.filter(({ visible }) => !visible).map(({ id }) => id),
  };
}

/** Whether the layout is the default one: every widget on, in the default order. */
export function isDefaultLayout(layout: ResolvedLayout): boolean {
  return layout.every(({ id, visible }, index) => visible && id === DASHBOARD_WIDGETS[index]?.id);
}

/** The layout with `id` one place up (-1) or down (1); at an edge, or for an id not listed, it is unchanged. */
export function move(layout: ResolvedLayout, id: DashboardWidgetId, direction: -1 | 1): ResolvedLayout {
  const from = layout.findIndex((widget) => widget.id === id);
  const to = from + direction;
  if (from === -1 || to < 0 || to >= layout.length) return layout;
  const next = [...layout];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

/** The layout with the widget `id` turned on or off. */
export function setVisible(layout: ResolvedLayout, id: DashboardWidgetId, visible: boolean): ResolvedLayout {
  return layout.map((widget) => (widget.id === id ? { ...widget, visible } : widget));
}

/** Why the draft cannot be saved, or `null` when it can: at least one widget on, and a change from `opening`. */
export function saveBlocker(opening: ResolvedLayout, draft: ResolvedLayout): string | null {
  if (!draft.some(({ visible }) => visible)) return 'Turn on at least one widget to save.';
  const same = draft.every(
    (widget, index) => widget.id === opening[index]?.id && widget.visible === opening[index]?.visible,
  );
  return same ? 'Change the layout to save.' : null;
}
