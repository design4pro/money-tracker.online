import { createFileRoute, useRouter } from '@tanstack/react-router';
import { SectionNav } from '~/components/section-nav';
import { TrackersPanel } from '~/components/trackers-panel';
import { offeredCurrencies } from '~/lib/currencies';
import { PLANNING_LINKS } from '~/lib/navigation';
import { getSettingsFn, listAccountsFn, listCategoriesFn, listCurrenciesFn, listTrackersFn } from '~/server/api';

export const Route = createFileRoute('/_app/trackers')({
  loader: async () => {
    const [trackers, categories, currencies, settings, accounts] = await Promise.all([
      listTrackersFn(),
      listCategoriesFn(),
      listCurrenciesFn(),
      getSettingsFn().catch(() => null),
      listAccountsFn(),
    ]);
    const baseCurrencyCode = settings?.baseCurrencyCode ?? null;
    return {
      trackers,
      categories,
      currencies: (settings ? offeredCurrencies(currencies, settings, accounts) : currencies).map((c) => c.code),
      baseCurrencyCode,
      // The server's UTC date at load: it places the trackers in their groups until the page knows the reader's date.
      loadedOn: new Date().toISOString().slice(0, 10),
    };
  },
  head: () => ({ meta: [{ title: 'Trackers - money-tracker.online' }] }),
  component: TrackersPage,
});

function TrackersPage() {
  const { trackers, categories, currencies, baseCurrencyCode, loadedOn } = Route.useLoaderData();
  const router = useRouter();
  return (
    <>
      <SectionNav label="Planning" links={PLANNING_LINKS} />
      <h1 className="mb-6 text-2xl font-semibold">Trackers</h1>
      <TrackersPanel
        trackers={trackers}
        categories={categories}
        currencies={currencies}
        baseCurrencyCode={baseCurrencyCode}
        loadedOn={loadedOn}
        onChanged={() => router.invalidate({ sync: true })}
      />
    </>
  );
}
