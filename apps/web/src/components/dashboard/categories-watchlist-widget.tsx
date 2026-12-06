import { categoryName } from '~/components/analytics-cards';
import { Sparkline } from '~/components/charts';
import { CategoriesWatchlistPicker } from '~/components/dashboard/categories-watchlist-picker';
import { SpendingChangeBadge } from '~/components/dashboard/spending-change';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { WidgetEmpty } from '~/components/dashboard/widget-empty';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';

import type { CategoryDto, CategoryMonthlyDto } from '@mt/shared';

/** Classes of the table's list layout, below a 34rem table: two lines per category. Literal, so Tailwind finds them. */
const LIST = '@max-[34rem]:p-0';

/**
 * Categories watchlist: one row per watched category with a sparkline of its last months, this month's spending and
 * how it changed against the month before. The categories are the user's watched ones, or the server's pick (the
 * biggest root categories) when there are none; a child's spending counts in its parent. Spending is net of refunds, never below 0.
 * Below a 34rem table (a phone, or a card in a narrow column) each category takes two lines: its name and change, then
 * its sparkline and amount. `monthly` is null when it could not be loaded.
 */
export function CategoriesWatchlistWidget({
  monthly,
  categories,
}: {
  monthly: CategoryMonthlyDto | null;
  categories: CategoryDto[];
}) {
  const month = monthly?.months.at(-1);
  return (
    <WidgetCard
      id="categories-watchlist"
      title="Categories watchlist"
      className="@container/watchlist"
      action={
        monthly &&
        month && (
          <>
            <CategoriesWatchlistPicker monthly={monthly} categories={categories} />
            <WidgetLink to="/analytics" search={{ month }} label="Open analytics" />
          </>
        )
      }
    >
      {monthly === null ? (
        <WidgetEmpty>The watchlist could not be loaded.</WidgetEmpty>
      ) : monthly.categories.length === 0 ? (
        <WidgetEmpty link={{ to: '/transactions', label: 'Add one on Transactions' }}>
          No spending in the last {monthly.months.length} months.
        </WidgetEmpty>
      ) : (
        <WatchlistTable monthly={monthly} categories={categories} />
      )}
    </WidgetCard>
  );
}

function WatchlistTable({ monthly, categories }: { monthly: CategoryMonthlyDto; categories: CategoryDto[] }) {
  const currency = monthly.currencyCode ?? '';
  const name = categoryName(categories);
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        {monthly.selection === 'top' ? 'Top categories' : 'Watched categories'}, last {monthly.months.length} months
      </p>
      {/*
        Fixed widths (table-fixed), so hiding amounts moves nothing. The category takes the free width. The sparkline
        keeps its 6rem; its box is the same whatever the amounts, hidden or shown.
      */}
      <div className="@container min-w-0 @7xl/watchlist:max-w-3xl">
        <Table aria-label="Watched categories by month" className="table-fixed @max-[34rem]:block">
          <TableHeader className="@max-[34rem]:sr-only">
            <TableRow>
              <TableHead scope="col">Category</TableHead>
              <TableHead scope="col" className="w-28">
                Trend
              </TableHead>
              <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                This month
              </TableHead>
              <TableHead scope="col" className="w-24 text-right">
                Change
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="@max-[34rem]:block">
            {monthly.categories.map(({ categoryId, series }) => {
              const current = series.at(-1)?.amount ?? '0';
              const previous = series.at(-2)?.amount ?? '0';
              const label = name(categoryId);
              return (
                <TableRow
                  key={categoryId}
                  className="@max-[34rem]:grid @max-[34rem]:grid-cols-[minmax(0,1fr)_10rem] @max-[34rem]:items-center @max-[34rem]:gap-x-3 @max-[34rem]:gap-y-1 @max-[34rem]:px-2 @max-[34rem]:py-2"
                >
                  <TableHead
                    scope="row"
                    title={label}
                    className={`font-normal ${LIST} @max-[34rem]:col-start-1 @max-[34rem]:row-start-1 @max-[34rem]:h-auto`}
                  >
                    {/* One line with "…" from 768px, two lines on a phone, which has no tooltip. */}
                    <span className="block truncate max-md:line-clamp-2 max-md:whitespace-normal max-md:wrap-break-word">
                      {label}
                    </span>
                  </TableHead>
                  <TableCell className={`${LIST} @max-[34rem]:col-start-1 @max-[34rem]:row-start-2`}>
                    <Sparkline name={label} points={series} currency={currency} />
                  </TableCell>
                  <TableCell className={`text-right ${LIST} @max-[34rem]:col-start-2 @max-[34rem]:row-start-2`}>
                    <Money amount={current} currency={currency} fit={AMOUNT_BOX} />
                  </TableCell>
                  <TableCell className={`text-right ${LIST} @max-[34rem]:col-start-2 @max-[34rem]:row-start-1`}>
                    <SpendingChangeBadge current={current} previous={previous} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
