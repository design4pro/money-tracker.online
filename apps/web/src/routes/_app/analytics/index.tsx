import { createFileRoute } from '@tanstack/react-router';
import { CashFlowCard } from '~/components/analytics-cards';
import { CashFlowSummary } from '~/components/cash-flow-summary';
import { ExpensesStructureRange } from '~/components/dashboard/expenses-structure-widget';
import { MoneyFlowCard } from '~/components/money-flow-card';
import { PageDataError } from '~/components/route-status';
import { resolveReportRange } from '~/lib/report-range';
import { getCashFlowFn, getMoneyFlowFn, getSpendingByCategoryRangeFn, listCategoriesFn } from '~/server/api';

/** The Cash flow tab: how the report range went, its periods, its spending by category and where its income went. */
export const Route = createFileRoute('/_app/analytics/')({
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const range = resolveReportRange(deps, new Date().toISOString().slice(0, 10));
    const dates = { from: range.from, to: range.to };
    const [cashFlow, spending, moneyFlow, categories] = await Promise.all([
      getCashFlowFn({ data: range }),
      getSpendingByCategoryRangeFn({ data: dates }),
      getMoneyFlowFn({ data: dates }),
      listCategoriesFn(),
    ]);
    return { cashFlow, spending, moneyFlow, categories };
  },
  component: CashFlowTab,
});

function CashFlowTab() {
  const { cashFlow, spending, moneyFlow, categories } = Route.useLoaderData();

  if (!cashFlow || !spending || !moneyFlow) return <PageDataError what="Analytics" />;
  return (
    <div className="grid grid-cols-1 gap-4">
      <CashFlowSummary cashFlow={cashFlow} />
      <CashFlowCard cashFlow={cashFlow} />
      <ExpensesStructureRange spending={spending} categories={categories} />
      <MoneyFlowCard moneyFlow={moneyFlow} />
    </div>
  );
}
