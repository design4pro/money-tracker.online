import { createFileRoute } from '@tanstack/react-router';
import { AccountsTable } from '~/components/accounts-table';
import { listAccountsFn } from '~/server/api';

export const Route = createFileRoute('/_app/accounts')({
  loader: () => listAccountsFn(),
  head: () => ({ meta: [{ title: 'Accounts - money-tracker.online' }] }),
  component: AccountsPage,
});

function AccountsPage() {
  const accounts = Route.useLoaderData();
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Accounts</h1>
      <AccountsTable accounts={accounts} />
    </>
  );
}
