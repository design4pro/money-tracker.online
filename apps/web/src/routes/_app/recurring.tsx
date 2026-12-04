import { createFileRoute, useRouter } from '@tanstack/react-router';
import { RecurringPanel } from '~/components/recurring-panel';
import { SectionNav } from '~/components/section-nav';
import { PLANNING_LINKS } from '~/lib/navigation';
import { listAccountsFn, listCategoriesFn, listRecurringFn } from '~/server/api';

export const Route = createFileRoute('/_app/recurring')({
  loader: async () => {
    const [rules, accounts, categories] = await Promise.all([listRecurringFn(), listAccountsFn(), listCategoriesFn()]);
    // In a server render this is the server's UTC day; it only places the upcoming list until the local date is known.
    return { rules, accounts, categories, loadedOn: new Date().toISOString().slice(0, 10) };
  },
  head: () => ({ meta: [{ title: 'Recurring payments - money-tracker.online' }] }),
  component: RecurringPage,
});

function RecurringPage() {
  const { rules, accounts, categories, loadedOn } = Route.useLoaderData();
  const router = useRouter();
  return (
    <>
      <SectionNav label="Planning" links={PLANNING_LINKS} />
      <h1 className="mb-6 text-2xl font-semibold">Recurring</h1>
      <RecurringPanel
        rules={rules}
        accounts={accounts}
        categories={categories}
        loadedOn={loadedOn}
        onChanged={() => router.invalidate()}
      />
    </>
  );
}
