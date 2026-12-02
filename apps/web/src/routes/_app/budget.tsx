import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { BudgetView } from '~/components/budget-view';
import { buttonVariants } from '~/components/ui/button';
import { monthLabel, shiftMonth } from '~/lib/months';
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

  if (!budget) return <p role="alert">The budget could not be loaded. Try again.</p>;
  if (!budget.currencyCode) {
    return (
      <>
        <h1 className="mb-6 text-2xl font-semibold">Budget</h1>
        <p>
          Choose a base currency in{' '}
          <Link to="/settings" className="underline">
            Settings
          </Link>{' '}
          first. Budget amounts are kept in it.
        </p>
      </>
    );
  }
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <h1 className="text-2xl font-semibold">Budget</h1>
        <nav aria-label="Month" className="flex items-center gap-2">
          <Link
            to="/budget"
            search={{ month: shiftMonth(budget.month, -1) }}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            Previous month
          </Link>
          <span aria-live="polite" className="min-w-36 text-center font-medium">
            {monthLabel(budget.month)}
          </span>
          <Link
            to="/budget"
            search={{ month: shiftMonth(budget.month, 1) }}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            Next month
          </Link>
        </nav>
      </div>
      <BudgetView budget={budget} categories={categories} onChanged={() => router.invalidate()} />
    </>
  );
}
