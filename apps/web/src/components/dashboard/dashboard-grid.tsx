import type { ReactNode } from 'react';
import { isDefaultLayout, type DashboardWidgetId, type ResolvedLayout } from '~/lib/dashboard-layout';
import { cn } from '~/lib/utils';

/**
 * The dashboard's widgets in the order they show, each with its place in the grid by column count. Cash flow is the
 * tallest widget (its month table has a row per month), so from 2 columns it takes the last column and two rows, and
 * the other widgets fill the columns beside it and then the rows below. NW is Net worth, LT Latest transactions, CF
 * Cash flow, ES Expenses structure, CW Categories watchlist, RC Recurring, BU Budget, GO Goals, CU Credit utilization,
 * FI FIRE progress, BT Balance trend, TR Trackers and AL Assets and liabilities:
 *
 * - 1 column: NW / LT / CF / ES / CW / RC / BU / GO / CU / FI / BT / TR / AL.
 * - 2 columns: NW NW / LT CF / ES CF / CW CW / RC BU / GO GO / CU CU / FI FI / BT BT / TR TR / AL AL.
 * - 3 columns: NW LT CF / ES ES CF / CW CW CW / RC BU BU / GO GO CU / FI FI FI / BT BT BT / TR TR TR / AL AL AL.
 * - 4 columns: NW NW LT CF / ES ES RC CF / CW CW BU BU / GO GO CU CU / FI FI FI FI / BT BT BT BT / TR TR TR TR /
 *   AL AL AL AL.
 *
 * A row in the middle of the grid stretches (RC BU), so its cards end together. Expenses structure and, at 4 columns,
 * Recurring sit beside Cash flow and keep their own height (`self-start`), as do the cards of the grid's last row,
 * so no card is a tall, mostly empty panel.
 *
 * `flow` is the placement for any other layout: the same column spans and no fixed start or row span, every card at
 * its own height, so the widgets fill the grid in the user's order with no holes forced by fixed positions.
 *
 * The classes are literal, so Tailwind finds them.
 */
export const DASHBOARD_LAYOUT: { id: DashboardWidgetId; place: string; flow: string }[] = [
  {
    id: 'net-worth',
    place: '@3xl/dashboard:col-span-2 @6xl/dashboard:col-span-1 @min-[120rem]/dashboard:col-span-2',
    flow: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-1 @min-[120rem]/dashboard:col-span-2',
  },
  { id: 'latest-transactions', place: '', flow: 'self-start' },
  {
    id: 'cash-flow',
    place:
      '@3xl/dashboard:col-start-2 @3xl/dashboard:row-span-2 @3xl/dashboard:row-start-2 @6xl/dashboard:col-start-3 @6xl/dashboard:row-start-1 @min-[120rem]/dashboard:col-start-4',
    flow: 'self-start',
  },
  // It keeps its own height: beside a 12-month Cash flow the row is far taller than its content.
  {
    id: 'expenses-structure',
    place: 'self-start @6xl/dashboard:col-span-2',
    flow: 'self-start @6xl/dashboard:col-span-2',
  },
  // A table of four columns with a sparkline: it takes the grid's width (2, 3 or 2 of 4 columns) under Cash flow.
  {
    id: 'categories-watchlist',
    place: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-3 @min-[120rem]/dashboard:col-span-2',
    flow: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-3 @min-[120rem]/dashboard:col-span-2',
  },
  {
    id: 'recurring',
    place: '@min-[120rem]/dashboard:col-start-3 @min-[120rem]/dashboard:row-start-2 @min-[120rem]/dashboard:self-start',
    flow: 'self-start',
  },
  {
    id: 'budget',
    place: '@6xl/dashboard:col-span-2 @min-[120rem]/dashboard:self-start',
    flow: 'self-start @6xl/dashboard:col-span-2',
  },
  { id: 'goals', place: 'self-start @3xl/dashboard:col-span-2', flow: 'self-start @3xl/dashboard:col-span-2' },
  {
    id: 'credit-utilization',
    place: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-1 @min-[120rem]/dashboard:col-span-2',
    flow: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-1 @min-[120rem]/dashboard:col-span-2',
  },
  // A ring beside a table of up to seven rows takes the full width from 2 columns, as Balance trend does; its content
  // stays centred in a 10rem ring and a table of at most 40rem, so the widest grids do not stretch it.
  {
    id: 'fire',
    place: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-3 @min-[120rem]/dashboard:col-span-4',
    flow: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-3 @min-[120rem]/dashboard:col-span-4',
  },
  // A full row from 2 columns: a chart of every day of the month wants the room.
  {
    id: 'balance-trend',
    place: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-3 @min-[120rem]/dashboard:col-span-4',
    flow: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-3 @min-[120rem]/dashboard:col-span-4',
  },
  // A full row from 2 columns, its trackers in two columns.
  {
    id: 'trackers',
    place: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-3 @min-[120rem]/dashboard:col-span-4',
    flow: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-3 @min-[120rem]/dashboard:col-span-4',
  },
  // The last row, full width from 2 columns, its two sides next to each other.
  {
    id: 'assets-liabilities',
    place: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-3 @min-[120rem]/dashboard:col-span-4',
    flow: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-3 @min-[120rem]/dashboard:col-span-4',
  },
];

/**
 * The dashboard's widget grid, with the widgets `layout` shows in its order. Its columns follow the content's width,
 * not the window's, since the sidebar can be resized: 1 column, 2 from 48rem, 3 from 72rem and 4 from 120rem. For the
 * default layout the widgets take their tuned places, and cards in a row stretch to the row's height; the row beside
 * the lower part of Cash flow is the flexible one (`1fr`), so a taller Cash flow grows that row only and the rows above
 * it keep their content's height. Any other layout flows: the DOM order is the visual order.
 */
export function DashboardGrid({
  layout,
  children,
}: {
  layout: ResolvedLayout;
  children: Record<DashboardWidgetId, ReactNode>;
}) {
  const tuned = isDefaultLayout(layout);
  const places = new Map(DASHBOARD_LAYOUT.map((entry) => [entry.id, entry]));
  return (
    <div className="@container/dashboard">
      <div
        className={cn(
          'grid grid-cols-1 gap-4 @3xl/dashboard:grid-cols-2 @6xl/dashboard:grid-cols-3 @min-[120rem]/dashboard:grid-cols-4',
          tuned && '@3xl/dashboard:grid-rows-[auto_auto_1fr] @6xl/dashboard:grid-rows-[auto_1fr]',
        )}
      >
        {layout
          .filter(({ visible }) => visible)
          .map(({ id }) => (
            <div key={id} className={cn('min-w-0', tuned ? places.get(id)!.place : places.get(id)!.flow)}>
              {children[id]}
            </div>
          ))}
      </div>
    </div>
  );
}
