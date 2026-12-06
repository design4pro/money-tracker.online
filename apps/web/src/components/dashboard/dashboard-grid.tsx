import type { ReactNode } from 'react';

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
  | 'balance-trend';

/**
 * The dashboard's widgets in the order they show, each with its place in the grid by column count. Cash flow is the
 * tallest widget (its month table has a row per month), so from 2 columns it takes the last column and two rows, and
 * the other widgets fill the columns beside it and then the rows below. NW is Net worth, LT Latest transactions, CF
 * Cash flow, ES Expenses structure, CW Categories watchlist, RC Recurring, BU Budget, GO Goals, CU Credit utilization
 * and BT Balance trend:
 *
 * - 1 column: NW / LT / CF / ES / CW / RC / BU / GO / CU / BT.
 * - 2 columns: NW NW / LT CF / ES CF / CW CW / RC BU / GO GO / CU CU / BT BT.
 * - 3 columns: NW LT CF / ES ES CF / CW CW CW / RC BU BU / GO GO CU / BT BT BT.
 * - 4 columns: NW NW LT CF / ES ES RC CF / CW CW BU BU / GO GO CU CU / BT BT BT BT.
 *
 * A row in the middle of the grid stretches (RC BU), so its cards end together. Expenses structure and, at 4 columns,
 * Recurring sit beside Cash flow and keep their own height (`self-start`), as do the cards of the grid's last row,
 * so no card is a tall, mostly empty panel.
 *
 * The classes are literal, so Tailwind finds them. Every widget listed here shows.
 */
export const DASHBOARD_LAYOUT: { id: DashboardWidgetId; place: string }[] = [
  {
    id: 'net-worth',
    place: '@3xl/dashboard:col-span-2 @6xl/dashboard:col-span-1 @min-[120rem]/dashboard:col-span-2',
  },
  { id: 'latest-transactions', place: '' },
  {
    id: 'cash-flow',
    place:
      '@3xl/dashboard:col-start-2 @3xl/dashboard:row-span-2 @3xl/dashboard:row-start-2 @6xl/dashboard:col-start-3 @6xl/dashboard:row-start-1 @min-[120rem]/dashboard:col-start-4',
  },
  // It keeps its own height: beside a 12-month Cash flow the row is far taller than its content.
  { id: 'expenses-structure', place: 'self-start @6xl/dashboard:col-span-2' },
  // A table of four columns with a sparkline: it takes the grid's width (2, 3 or 2 of 4 columns) under Cash flow.
  {
    id: 'categories-watchlist',
    place: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-3 @min-[120rem]/dashboard:col-span-2',
  },
  {
    id: 'recurring',
    place: '@min-[120rem]/dashboard:col-start-3 @min-[120rem]/dashboard:row-start-2 @min-[120rem]/dashboard:self-start',
  },
  { id: 'budget', place: '@6xl/dashboard:col-span-2 @min-[120rem]/dashboard:self-start' },
  { id: 'goals', place: 'self-start @3xl/dashboard:col-span-2' },
  {
    id: 'credit-utilization',
    place: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-1 @min-[120rem]/dashboard:col-span-2',
  },
  // The last row, full width from 2 columns: a chart of every day of the month wants the room.
  {
    id: 'balance-trend',
    place: 'self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-3 @min-[120rem]/dashboard:col-span-4',
  },
];

/**
 * The dashboard's widget grid. Its columns follow the content's width, not the window's, since the sidebar can be
 * resized: 1 column, 2 from 48rem, 3 from 72rem and 4 from 120rem. Cards in a row stretch to the row's height. The row
 * beside the lower part of Cash flow is the flexible one (`1fr`), so a taller Cash flow grows that row only and the
 * rows above it keep their content's height.
 */
export function DashboardGrid({ children }: { children: Record<DashboardWidgetId, ReactNode> }) {
  return (
    <div className="@container/dashboard">
      <div className="grid grid-cols-1 gap-4 @3xl/dashboard:grid-cols-2 @3xl/dashboard:grid-rows-[auto_auto_1fr] @6xl/dashboard:grid-cols-3 @6xl/dashboard:grid-rows-[auto_1fr] @min-[120rem]/dashboard:grid-cols-4">
        {DASHBOARD_LAYOUT.map(({ id, place }) => (
          <div key={id} className={`min-w-0 ${place}`}>
            {children[id]}
          </div>
        ))}
      </div>
    </div>
  );
}
