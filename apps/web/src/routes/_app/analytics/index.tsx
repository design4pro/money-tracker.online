import { createFileRoute } from '@tanstack/react-router';
import { CashFlowCard } from '~/components/analytics-cards';
import { CashFlowSummary } from '~/components/cash-flow-summary';
import { ExpensesStructureRange } from '~/components/dashboard/expenses-structure-widget';
import { PageDataError } from '~/components/route-status';
import { resolveReportRange } from '~/lib/report-range';
import { getCashFlowFn, getSpendingByCategoryRangeFn, listCategoriesFn } from '~/server/api';

/** The Cash flow tab: how the report range went, its periods, and its spending by category. */
export const Route = createFileRoute('/_app/analytics/')({
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const range = resolveReportRange(deps, new Date().toISOString().slice(0, 10));
    const [cashFlow, spending, categories] = await Promise.all([
      getCashFlowFn({ data: range }),
      getSpendingByCategoryRangeFn({ data: { from: range.from, to: range.to } }),
      listCategoriesFn(),
    ]);
    return { cashFlow, spending, categories };
  },
  component: CashFlowTab,
});

function CashFlowTab() {
  const { cashFlow, spending, categories } = Route.useLoaderData();

  if (!cashFlow || !spending) return <PageDataError what="Analytics" />;
  return (
    <div className="grid grid-cols-1 gap-4">
      <CashFlowSummary cashFlow={cashFlow} />
      <CashFlowCard cashFlow={cashFlow} />
      <ExpensesStructureRange spending={spending} categories={categories} />
    </div>
  );
}
