import { CashFlowCard, categoryName, SpendingCard } from '~/components/analytics-cards';
import { Money } from '~/components/money';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { formatDate } from '~/lib/format';

import type { CategoryDto, OverviewDto, TransactionDto } from '@mt/shared';

/** Figures of one month: net worth, income and spending, spending by category and the recent months. */
export function DashboardView({
  overview,
  categories,
  recent,
}: {
  overview: OverviewDto;
  categories: CategoryDto[];
  recent: TransactionDto[];
}) {
  const currency = overview.currencyCode ?? '';
  const { totals } = overview;
  const name = categoryName(categories);

  return (
    <>
      {/*
        Columns by the content's width, not the window's: four only where each card is at least 15rem wide, two where
        each is at least 11rem.
      */}
      <div className="mb-8 @container">
        <section
          aria-label="Summary"
          className="grid grid-cols-1 gap-4 @min-[23rem]:grid-cols-2 @min-[63rem]:grid-cols-4"
        >
          {[
            { label: 'Net worth', amount: overview.netWorth },
            { label: 'Income', amount: totals.income },
            { label: 'Expenses', amount: totals.expense },
            { label: 'Net result', amount: totals.net, change: true },
          ].map(({ label, amount, change }) => (
            <Card key={label} variant="layer" role="group" aria-label={label} className="@container min-w-0">
              <CardHeader>
                <p className="text-sm text-muted-foreground">{label}</p>
              </CardHeader>
              {/*
                The figure scales with the card. A long amount shrinks further, by its length, to fit the card's width
                less its 2rem of padding, but never below 14px. From a 15rem card 12 digits fit on one line at 14px. A
                narrower card always keeps room for two lines, amounts shown or hidden, and a long amount breaks after
                its currency code. The line keeps the height of the usual size, so hiding amounts moves nothing.
              */}
              <CardContent className="text-[clamp(1.125rem,8cqi,1.75rem)] leading-tight font-semibold @max-[15rem]:min-h-[calc(2lh+2rem)]">
                <Money
                  amount={amount}
                  currency={currency}
                  change={change}
                  fit="calc(100cqi - 2rem)"
                  fitMin="14px"
                  wrap
                />
              </CardContent>
            </Card>
          ))}
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <CashFlowCard overview={overview} title={`Last ${overview.trend.length} months`} className="lg:col-span-2" />

        {/* As tall as its rows: beside the taller cash flow card it does not stretch into an empty panel. */}
        <Card variant="layer" aria-labelledby="recent" className="min-w-0 self-start">
          <CardHeader>
            <CardTitle role="heading" aria-level={2} id="recent" className="text-lg">
              Recent transactions
            </CardTitle>
          </CardHeader>
          <CardContent>
            {recent.length === 0 ? (
              <p className="text-sm text-muted-foreground">No transactions yet.</p>
            ) : (
              // The amount has a 7.5rem column, so hiding amounts leaves the text beside it as wide as it was. Each
              // item has two lines (the text and its date); a long amount may take both. Both columns stretch to the
              // item's height, so the amount's box is as tall whether it shows, wraps or is hidden.
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 text-sm">
                {recent.map((t) => (
                  <li key={t.id} className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-3">
                    <span className="min-w-0">
                      <span className="block truncate">{t.note ?? name(t.categoryId)}</span>
                      <time dateTime={t.time} className="text-caption text-muted-foreground">
                        {formatDate(t.time)}
                      </time>
                    </span>
                    <span className="text-right">
                      <Money
                        amount={t.amount}
                        currency={t.currencyCode}
                        flow={t.type === 'income' ? 'in' : 'out'}
                        fit="7.5rem"
                        wrap
                      />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <SpendingCard overview={overview} categories={categories} className="lg:col-span-3" />
      </div>
    </>
  );
}
