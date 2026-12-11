import { describe, expect, it } from 'vitest';

import {
  DASHBOARD_WIDGETS,
  isDefaultLayout,
  move,
  resolveLayout,
  saveBlocker,
  setVisible,
  toPreference,
} from '../src/lib/dashboard-layout';

const defaultIds = [
  'net-worth',
  'latest-transactions',
  'cash-flow',
  'expenses-structure',
  'categories-watchlist',
  'recurring',
  'budget',
  'goals',
  'credit-utilization',
  'fire',
  'balance-trend',
  'trackers',
  'assets-liabilities',
];
const ids = (layout: { id: string }[]) => layout.map(({ id }) => id);
const hiddenIds = (layout: { id: string; visible: boolean }[]) => layout.filter((w) => !w.visible).map(({ id }) => id);

describe('DASHBOARD_WIDGETS', () => {
  it('lists every widget in the default order with its title', () => {
    expect(ids(DASHBOARD_WIDGETS)).toEqual(defaultIds);
    expect(DASHBOARD_WIDGETS.map(({ title }) => title)).toEqual([
      'Net worth',
      'Latest transactions',
      'Cash flow',
      'Expenses structure',
      'Categories watchlist',
      'Recurring',
      'Budget',
      'Goals',
      'Credit utilization',
      'FIRE progress',
      'Balance trend',
      'Trackers',
      'Assets and liabilities',
    ]);
  });
});

describe('resolveLayout', () => {
  it('gives every widget, on, in the default order for nothing stored', () => {
    const layout = resolveLayout(null);
    expect(ids(layout)).toEqual(defaultIds);
    expect(hiddenIds(layout)).toEqual([]);
  });

  it('follows a stored order and hidden list', () => {
    const layout = resolveLayout({
      order: ['goals', 'budget', ...defaultIds.filter((id) => !['goals', 'budget'].includes(id))],
      hidden: ['budget'],
    });
    expect(ids(layout).slice(0, 2)).toEqual(['goals', 'budget']);
    expect(hiddenIds(layout)).toEqual(['budget']);
  });

  it('drops unknown ids and keeps the first copy of a repeated id', () => {
    const layout = resolveLayout({ order: ['ghost', 'budget', 'goals', 'budget'], hidden: ['ghost'] });
    expect(ids(layout).slice(0, 2)).toEqual(['budget', 'goals']);
    expect(ids(layout)).toHaveLength(defaultIds.length);
    expect(ids(layout)).not.toContain('ghost');
    expect(hiddenIds(layout)).toEqual([]);
  });

  it('appends a known widget missing from order at the end, in default order and on', () => {
    const layout = resolveLayout({ order: ['goals', 'net-worth'], hidden: [] });
    expect(ids(layout)).toEqual([
      'goals',
      'net-worth',
      ...defaultIds.filter((id) => id !== 'goals' && id !== 'net-worth'),
    ]);
    expect(hiddenIds(layout)).toEqual([]);
  });

  it('honours a hidden id that is not in order', () => {
    const layout = resolveLayout({ order: ['budget'], hidden: ['goals'] });
    expect(ids(layout)[0]).toBe('budget');
    expect(hiddenIds(layout)).toEqual(['goals']);
  });

  it('shows the stale layout of the e2e case: Budget first, Goals hidden', () => {
    const layout = resolveLayout({ order: ['ghost', 'budget'], hidden: ['ghost', 'goals'] });
    expect(ids(layout)).toEqual(['budget', ...defaultIds.filter((id) => id !== 'budget')]);
    expect(hiddenIds(layout)).toEqual(['goals']);
  });
});

describe('toPreference', () => {
  it('lists the order and the hidden ids', () => {
    const layout = setVisible(move(resolveLayout(null), 'cash-flow', -1), 'budget', false);
    const preference = toPreference(layout);
    expect(preference.order.slice(0, 3)).toEqual(['net-worth', 'cash-flow', 'latest-transactions']);
    expect(preference.hidden).toEqual(['budget']);
  });

  it('round-trips through resolveLayout', () => {
    const layout = setVisible(move(move(resolveLayout(null), 'goals', -1), 'goals', -1), 'recurring', false);
    expect(resolveLayout(toPreference(layout))).toEqual(layout);
  });
});

describe('isDefaultLayout', () => {
  it('is true for nothing stored and false after a move or a hide', () => {
    expect(isDefaultLayout(resolveLayout(null))).toBe(true);
    expect(isDefaultLayout(move(resolveLayout(null), 'goals', -1))).toBe(false);
    expect(isDefaultLayout(setVisible(resolveLayout(null), 'goals', false))).toBe(false);
  });

  it('is true again once a move is undone', () => {
    const moved = move(move(resolveLayout(null), 'goals', -1), 'goals', 1);
    expect(isDefaultLayout(moved)).toBe(true);
  });
});

describe('move', () => {
  it('swaps a widget with its neighbour and leaves the input alone', () => {
    const before = resolveLayout(null);
    const after = move(before, 'cash-flow', -1);
    expect(ids(after).slice(0, 3)).toEqual(['net-worth', 'cash-flow', 'latest-transactions']);
    expect(ids(before)).toEqual(defaultIds);
    expect(ids(move(before, 'cash-flow', 1)).slice(2, 4)).toEqual(['expenses-structure', 'cash-flow']);
  });

  it('keeps a widget visible state when it moves', () => {
    const layout = move(setVisible(resolveLayout(null), 'cash-flow', false), 'cash-flow', -1);
    expect(hiddenIds(layout)).toEqual(['cash-flow']);
  });

  it('does nothing at the edges or for an unknown id', () => {
    const layout = resolveLayout(null);
    expect(move(layout, 'net-worth', -1)).toEqual(layout);
    expect(move(layout, 'assets-liabilities', 1)).toEqual(layout);
    expect(move(layout, 'ghost' as never, 1)).toEqual(layout);
  });
});

describe('setVisible', () => {
  it('turns one widget off and on', () => {
    const off = setVisible(resolveLayout(null), 'budget', false);
    expect(hiddenIds(off)).toEqual(['budget']);
    expect(hiddenIds(setVisible(off, 'budget', true))).toEqual([]);
  });
});

describe('saveBlocker', () => {
  const opening = resolveLayout(null);

  it('is null for a changed layout with a widget on', () => {
    expect(saveBlocker(opening, move(opening, 'goals', -1))).toBeNull();
    expect(saveBlocker(opening, setVisible(opening, 'goals', false))).toBeNull();
  });

  it('asks for a change when nothing changed', () => {
    expect(saveBlocker(opening, opening)).toBe('Change the layout to save.');
  });

  it('asks for a widget when every one is off, even though that is a change', () => {
    const none = DASHBOARD_WIDGETS.reduce((layout, { id }) => setVisible(layout, id, false), opening);
    expect(saveBlocker(opening, none)).toBe('Turn on at least one widget to save.');
  });
});
