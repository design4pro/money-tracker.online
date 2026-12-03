import { createFileRoute, Link } from '@tanstack/react-router';
import { DashboardView } from '~/components/dashboard-view';
import { MonthNav } from '~/components/month-nav';
import { PageDataError } from '~/components/route-status';
import { getOverviewFn, listCategoriesFn, listTransactionsFn } from '~/server/api';

import { MONTH_PATTERN } from '@mt/shared';

export const Route = createFileRoute('/_app/dashboard')({
  validateSearch: (search: Record<string, unknown>): { month?: string } => ({
    month: typeof search.month === 'string' && MONTH_PATTERN.test(search.month) ? search.month : undefined,
  }),
  loaderDeps: ({ search }) => ({ month: search.month }),
  loader: async ({ deps }) => {
    const [overview, categories, page] = await Promise.all([
      getOverviewFn({ data: deps }),
      listCategoriesFn(),
      listTransactionsFn({ data: {} }),
    ]);
    return { overview, categories, recent: page.items.slice(0, 5) };
  },
  head: () => ({ meta: [{ title: 'Dashboard - money-tracker.online' }] }),
  component: DashboardPage,
});

function DashboardPage() {
  const { overview, categories, recent } = Route.useLoaderData();

  if (!overview) return <PageDataError what="The dashboard" />;
  if (!overview.currencyCode) {
    return (
      <>
        <h1 className="mb-6 text-2xl font-semibold">Dashboard</h1>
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
        <h1 className="text-2xl">Dashboard</h1>
        <MonthNav to="/dashboard" month={overview.month} />
      </div>
      <DashboardView overview={overview} categories={categories} recent={recent} />
    </>
  );
}
