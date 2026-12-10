import { createFileRoute, useRouter } from '@tanstack/react-router';
import { RecurringPanel } from '~/components/recurring-panel';
import { SectionNav } from '~/components/section-nav';
import { offeredCurrencies } from '~/lib/currencies';
import { PLANNING_LINKS } from '~/lib/navigation';
import { getSettingsFn, listAccountsFn, listCategoriesFn, listCurrenciesFn, listRecurringFn } from '~/server/api';

export const Route = createFileRoute('/_app/recurring')({
  loader: async () => {
    const [rules, accounts, categories, currencies, settings] = await Promise.all([
      listRecurringFn(),
      listAccountsFn(),
      listCategoriesFn(),
      listCurrenciesFn(),
      getSettingsFn(),
    ]);
    // The server's UTC date at load. Before hydration it places the upcoming list and, through `overdueBefore`, decides
    // the overdue labels for dates before the day before it. It must stay the UTC date at load time: the guarantee that
    // those labels hold in every time zone depends on it.
    return {
      rules,
      accounts,
      categories,
      currencies: offeredCurrencies(currencies, settings, accounts),
      loadedOn: new Date().toISOString().slice(0, 10),
    };
  },
  head: () => ({ meta: [{ title: 'Recurring payments - money-tracker.online' }] }),
  component: RecurringPage,
});

function RecurringPage() {
  const { rules, accounts, categories, currencies, loadedOn } = Route.useLoaderData();
  const router = useRouter();
  return (
    <>
      <SectionNav label="Planning" links={PLANNING_LINKS} />
      <h1 className="mb-6 text-2xl font-semibold">Recurring</h1>
      <RecurringPanel
        rules={rules}
        accounts={accounts}
        categories={categories}
        currencies={currencies}
        loadedOn={loadedOn}
        onChanged={() => router.invalidate({ sync: true })}
      />
    </>
  );
}
