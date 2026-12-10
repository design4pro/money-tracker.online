import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { BudgetOverview } from '~/components/budget-overview';
import { BudgetView } from '~/components/budget-view';
import { MonthNav } from '~/components/month-nav';
import { PageDataError } from '~/components/route-status';
import { SectionNav } from '~/components/section-nav';
import { PLANNING_LINKS } from '~/lib/navigation';
import { getBudgetFn, listCategoriesFn } from '~/server/api';

import { MONTH_PATTERN } from '@mt/shared';

export const Route = createFileRoute('/_app/budget')({
  validateSearch: (search: Record<string, unknown>): { month?: string } => ({
    month: typeof search.month === 'string' && MONTH_PATTERN.test(search.month) ? search.month : undefined,
  }),
  loaderDeps: ({ search }) => ({ month: search.month }),
  loader: async ({ deps }) => {
    const [budget, categories] = await Promise.all([getBudgetFn({ data: deps }), listCategoriesFn()]);
    return { budget, categories };
  },
  head: () => ({ meta: [{ title: 'Budget - money-tracker.online' }] }),
  component: BudgetPage,
});

function BudgetPage() {
  const { budget, categories } = Route.useLoaderData();
  const router = useRouter();

  if (!budget) return <PageDataError what="The budget" />;
  if (!budget.currencyCode) {
    return (
      <>
        <SectionNav label="Planning" links={PLANNING_LINKS} />
        <h1 className="mb-6 text-2xl font-semibold">Budget</h1>
        <p>
          Choose a base currency in{' '}
          <Link to="/settings" className="text-link underline underline-offset-4">
            Settings
          </Link>{' '}
          first. Budget amounts are kept in it.
        </p>
      </>
    );
  }
  return (
    <>
      <SectionNav label="Planning" links={PLANNING_LINKS} />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="text-2xl">Budget</h1>
        <MonthNav to="/budget" month={budget.month} />
      </div>
      <BudgetOverview budget={budget} onChanged={() => router.invalidate({ sync: true })} />
      <BudgetView budget={budget} categories={categories} onChanged={() => router.invalidate({ sync: true })} />
    </>
  );
}
