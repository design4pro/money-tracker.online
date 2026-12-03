import { createFileRoute, useRouter } from '@tanstack/react-router';
import { RecurringPanel } from '~/components/recurring-panel';
import { SectionNav } from '~/components/section-nav';
import { PLANNING_LINKS } from '~/lib/navigation';
import { listAccountsFn, listCategoriesFn, listRecurringFn } from '~/server/api';

export const Route = createFileRoute('/_app/recurring')({
  loader: async () => {
    const [rules, accounts, categories] = await Promise.all([listRecurringFn(), listAccountsFn(), listCategoriesFn()]);
    return { rules, accounts, categories };
  },
  head: () => ({ meta: [{ title: 'Recurring payments - money-tracker.online' }] }),
  component: RecurringPage,
});

function RecurringPage() {
  const { rules, accounts, categories } = Route.useLoaderData();
  const router = useRouter();
  return (
    <>
      <SectionNav label="Planning" links={PLANNING_LINKS} />
      <h1 className="mb-6 text-2xl font-semibold">Recurring</h1>
      <RecurringPanel rules={rules} accounts={accounts} categories={categories} onChanged={() => router.invalidate()} />
    </>
  );
}
