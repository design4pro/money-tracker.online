import { createFileRoute, Link } from '@tanstack/react-router';
import { CashFlowCard, SpendingCard } from '~/components/analytics-cards';
import { MonthNav } from '~/components/month-nav';
import { PageDataError } from '~/components/route-status';
import { getOverviewFn, listCategoriesFn } from '~/server/api';

import { MONTH_PATTERN } from '@mt/shared';

/** The cash-flow chart covers a year, ending at the chosen month. */
const MONTHS = 12;

export const Route = createFileRoute('/_app/analytics')({
  validateSearch: (search: Record<string, unknown>): { month?: string } => ({
    month: typeof search.month === 'string' && MONTH_PATTERN.test(search.month) ? search.month : undefined,
  }),
  loaderDeps: ({ search }) => ({ month: search.month }),
  loader: async ({ deps }) => {
    const [overview, categories] = await Promise.all([
      getOverviewFn({ data: { month: deps.month, months: MONTHS } }),
      listCategoriesFn(),
    ]);
    return { overview, categories };
  },
  head: () => ({ meta: [{ title: 'Analytics - money-tracker.online' }] }),
  component: AnalyticsPage,
});

function AnalyticsPage() {
  const { overview, categories } = Route.useLoaderData();

  if (!overview) return <PageDataError what="Analytics" />;
  if (!overview.currencyCode) {
    return (
      <>
        <h1 className="mb-6 text-2xl font-semibold">Analytics</h1>
        <p>
          Choose a base currency in{' '}
          <Link to="/settings" className="text-link underline underline-offset-4">
            Settings
          </Link>{' '}
          first. The figures are shown in it.
        </p>
      </>
    );
  }
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="text-2xl">Analytics</h1>
        <MonthNav to="/analytics" month={overview.month} />
      </div>
      <div className="grid grid-cols-1 gap-4">
        {/* The card spans the page, so the chart gets more height to keep its bars from looking flat. */}
        <CashFlowCard
          overview={overview}
          title={`Cash flow, last ${overview.trend.length} months`}
          chartClassName="md:h-72"
        />
        <SpendingCard overview={overview} categories={categories} />
      </div>
    </>
  );
}
