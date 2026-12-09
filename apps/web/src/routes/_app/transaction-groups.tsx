import { createFileRoute, useRouter } from '@tanstack/react-router';
import { TransactionGroupsView } from '~/components/transaction-groups-view';
import { getSettingsFn, listTransactionGroupsFn } from '~/server/api';

export const Route = createFileRoute('/_app/transaction-groups')({
  loader: async () => {
    const [groups, baseCurrencyCode] = await Promise.all([
      listTransactionGroupsFn(),
      // Without a base currency there is nothing to total in.
      getSettingsFn().then(
        (settings) => settings.baseCurrencyCode,
        () => null,
      ),
    ]);
    return { groups, baseCurrencyCode };
  },
  head: () => ({ meta: [{ title: 'Transaction groups - money-tracker.online' }] }),
  component: TransactionGroupsPage,
});

function TransactionGroupsPage() {
  const { groups, baseCurrencyCode } = Route.useLoaderData();
  const router = useRouter();
  return (
    <TransactionGroupsView
      groups={groups}
      baseCurrencyCode={baseCurrencyCode}
      onChanged={() => router.invalidate({ sync: true })}
    />
  );
}
