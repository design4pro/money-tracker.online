import { createFileRoute, useRouter } from '@tanstack/react-router';
import { AccountForm } from '~/components/account-form';
import { AccountsTable } from '~/components/accounts-table';
import { listAccountsFn, listCurrenciesFn } from '~/server/api';

export const Route = createFileRoute('/_app/accounts')({
  loader: async () => {
    const [accounts, currencies] = await Promise.all([listAccountsFn(), listCurrenciesFn()]);
    return { accounts, currencies };
  },
  head: () => ({ meta: [{ title: 'Accounts - money-tracker.online' }] }),
  component: AccountsPage,
});

function AccountsPage() {
  const { accounts, currencies } = Route.useLoaderData();
  const router = useRouter();
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Accounts</h1>
      <AccountForm currencies={currencies} onCreated={() => router.invalidate()} />
      <AccountsTable accounts={accounts} />
    </>
  );
}
