import { Money } from '~/components/money';
import { Card, CardContent, CardHeader } from '~/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { monthLabel } from '~/lib/months';
import { barPercent, largest } from '~/lib/shares';

import { categoryPath } from '@mt/shared';
import type { CategoryDto, OverviewDto } from '@mt/shared';

/** A bar whose meaning is always written next to it; the bar itself is decoration for sighted users. */
function Bar({ percent, color = 'bg-primary' }: { percent: number; color?: string }) {
  return (
    <span aria-hidden="true" className="my-1 block h-2 w-full rounded bg-muted">
      <span className={`block h-2 rounded ${color}`} style={{ width: `${percent}%` }} />
    </span>
  );
}

/** Figures of one month: net worth, income and spending, spending by category and the recent months. */
export function DashboardView({ overview, categories }: { overview: OverviewDto; categories: CategoryDto[] }) {
  const currency = overview.currencyCode ?? '';
  const { totals } = overview;
  const topSpending = overview.byCategory[0]?.amount ?? '0';
  const trendMax = largest(overview.trend.flatMap((m) => [m.income, m.expense]));
  const worthOf = new Map(overview.netWorthTrend.map((m) => [m.month, m.netWorth]));
  const name = (categoryId: string | null) => (categoryId ? categoryPath(categoryId, categories) : 'No category');

  return (
    <>
      <section aria-label="Summary" className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Net worth', amount: overview.netWorth },
          { label: 'Income', amount: totals.income },
          { label: 'Expenses', amount: totals.expense },
          { label: 'Net result', amount: totals.net },
        ].map(({ label, amount }) => (
          <Card key={label} role="group" aria-label={label}>
            <CardHeader>
              <p className="text-sm text-muted-foreground">{label}</p>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">
              <Money amount={amount} currency={currency} />
            </CardContent>
          </Card>
        ))}
      </section>

      <section aria-labelledby="by-category" className="mb-8">
        <h2 id="by-category" className="mb-3 text-lg font-semibold">
          Spending by category in {monthLabel(overview.month)}
        </h2>
        {overview.byCategory.length === 0 ? (
          <p className="text-muted-foreground">No spending this month.</p>
        ) : (
          <Table aria-label="Spending by category">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Category</TableHead>
                <TableHead scope="col" className="w-1/3">
                  Share of the largest
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Spent
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {overview.byCategory.map((row) => (
                <TableRow key={row.categoryId ?? 'none'}>
                  <TableCell>{name(row.categoryId)}</TableCell>
                  <TableCell>
                    <Bar percent={barPercent(row.amount, topSpending)} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Money amount={row.amount} currency={currency} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section aria-labelledby="trend">
        <h2 id="trend" className="mb-3 text-lg font-semibold">
          Last {overview.trend.length} months
        </h2>
        <Table aria-label="Income and expenses by month">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Month</TableHead>
              <TableHead scope="col" className="text-right">
                Income
              </TableHead>
              <TableHead scope="col" className="text-right">
                Expenses
              </TableHead>
              <TableHead scope="col" className="text-right">
                Net
              </TableHead>
              <TableHead scope="col" className="text-right">
                Net worth at month end
              </TableHead>
              <TableHead scope="col" className="w-1/4">
                Income and expenses
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...overview.trend].reverse().map((m) => (
              <TableRow key={m.month}>
                <TableHead scope="row">{monthLabel(m.month)}</TableHead>
                <TableCell className="text-right">
                  <Money amount={m.income} currency={currency} />
                </TableCell>
                <TableCell className="text-right">
                  <Money amount={m.expense} currency={currency} />
                </TableCell>
                <TableCell className="text-right">
                  <Money amount={m.net} currency={currency} />
                </TableCell>
                <TableCell className="text-right">
                  <Money amount={worthOf.get(m.month) ?? '0'} currency={currency} />
                </TableCell>
                <TableCell>
                  <Bar percent={barPercent(m.income, trendMax)} color="bg-success" />
                  <Bar percent={barPercent(m.expense, trendMax)} color="bg-destructive" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </>
  );
}
