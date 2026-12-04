import type { ReactNode } from 'react';

export type DashboardWidgetId = 'net-worth' | 'latest-transactions' | 'cash-flow' | 'expenses-structure';

/**
 * The dashboard's widgets in the order they show, each with its width: `one` column, `wide` (two columns from two),
 * or `full` (two columns of two or three, all four of four). With these spans the grid has no gaps at any column count:
 *
 * - 1 column: every widget on its own row.
 * - 2 columns: Net worth | Latest transactions, Cash flow | Expenses structure.
 * - 3 columns: Net worth, Latest transactions | Cash flow, Expenses structure.
 * - 4 columns: Net worth, Latest transactions, Cash flow | Expenses structure.
 *
 * Every widget listed here shows.
 */
export const DASHBOARD_LAYOUT: { id: DashboardWidgetId; span: 'one' | 'wide' | 'full' }[] = [
  { id: 'net-worth', span: 'wide' },
  { id: 'latest-transactions', span: 'one' },
  { id: 'cash-flow', span: 'one' },
  { id: 'expenses-structure', span: 'full' },
];

/** Literal class names, so Tailwind finds them. */
const SPAN_CLASS = {
  one: '',
  wide: '@3xl/dashboard:col-span-2',
  full: '@3xl/dashboard:col-span-2 @min-[120rem]/dashboard:col-span-4',
} as const;

/**
 * The dashboard's widget grid. Its columns follow the content's width, not the window's, since the sidebar can be
 * resized: 1 column, 2 from 48rem, 3 from 72rem and 4 from 120rem. Cards in a row stretch to the row's height.
 */
export function DashboardGrid({ children }: { children: Record<DashboardWidgetId, ReactNode> }) {
  return (
    <div className="@container/dashboard">
      <div className="grid grid-cols-1 gap-4 @3xl/dashboard:grid-cols-2 @6xl/dashboard:grid-cols-3 @min-[120rem]/dashboard:grid-cols-4">
        {DASHBOARD_LAYOUT.map(({ id, span }) => (
          <div key={id} className={`min-w-0 ${SPAN_CLASS[span]}`}>
            {children[id]}
          </div>
        ))}
      </div>
    </div>
  );
}
