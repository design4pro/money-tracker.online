import { createFileRoute } from '@tanstack/react-router';
import { CashFlowCard, SpendingCard } from '~/components/analytics-cards';
import { PageDataError } from '~/components/route-status';
import { resolveReportRange } from '~/lib/report-range';
import { getCashFlowFn, getOverviewFn, listCategoriesFn } from '~/server/api';

/** The Cash flow tab. The spending card below it covers one month: the one the report range ends in. */
export const Route = createFileRoute('/_app/analytics/')({
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const range = resolveReportRange(deps, new Date().toISOString().slice(0, 10));
    const [cashFlow, overview, categories] = await Promise.all([
      getCashFlowFn({ data: range }),
      getOverviewFn({ data: { month: range.to.slice(0, 7), months: 1 } }),
      listCategoriesFn(),
    ]);
    return { cashFlow, overview, categories };
  },
  component: CashFlowTab,
});

function CashFlowTab() {
  const { cashFlow, overview, categories } = Route.useLoaderData();

  if (!cashFlow || !overview) return <PageDataError what="Analytics" />;
  return (
    <div className="grid grid-cols-1 gap-4">
      <CashFlowCard cashFlow={cashFlow} />
      <SpendingCard overview={overview} categories={categories} />
    </div>
  );
}
