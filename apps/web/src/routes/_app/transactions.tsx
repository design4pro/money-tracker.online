import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { TransactionForm } from '~/components/transaction-form';
import { TransactionsTable } from '~/components/transactions-table';
import { Select } from '~/components/ui/select';
import { listAccountsFn, listTransactionsFn } from '~/server/api';

import type { TransactionDto } from '@mt/shared';

export const Route = createFileRoute('/_app/transactions')({
  validateSearch: (search: Record<string, unknown>): { accountId?: string } => ({
    accountId: typeof search.accountId === 'string' ? search.accountId : undefined,
  }),
  loaderDeps: ({ search }) => ({ accountId: search.accountId }),
  loader: async ({ deps }) => {
    const [accounts, page] = await Promise.all([listAccountsFn(), listTransactionsFn({ data: deps })]);
    // `loadedAt` resets the table's "load more" state whenever the data is reloaded.
    return { accounts, page, loadedAt: Date.now() };
  },
  head: () => ({ meta: [{ title: 'Transactions - money-tracker.online' }] }),
  component: TransactionsPage,
});

function TransactionsPage() {
  const { accounts, page, loadedAt } = Route.useLoaderData();
  const router = useRouter();
  const [editing, setEditing] = useState<TransactionDto | null>(null);
  const { accountId } = Route.useSearch();
  const navigate = Route.useNavigate();

  const refresh = async () => {
    setEditing(null);
    await router.invalidate();
  };

  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Transactions</h1>
      {accounts.length === 0 ? (
        <p className="mb-6 text-muted-foreground">Add an account first to record transactions.</p>
      ) : editing ? (
        <TransactionForm
          key={editing.id}
          accounts={accounts}
          transaction={editing}
          onDone={refresh}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <TransactionForm accounts={accounts} defaultAccountId={accountId} onDone={refresh} />
      )}
      <div className="mb-4 flex items-center gap-2">
        <label htmlFor="account-filter" className="text-sm font-medium">
          Filter by account
        </label>
        <Select
          id="account-filter"
          className="w-auto"
          value={accountId ?? ''}
          onChange={(event) => navigate({ search: { accountId: event.target.value || undefined } })}
        >
          <option value="">All accounts</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </Select>
      </div>
      {/* Keyed by the filter and the load time so "load more" state resets when either changes. */}
      <TransactionsTable
        key={`${accountId ?? 'all'}-${loadedAt}`}
        accounts={accounts}
        initialPage={page}
        accountId={accountId}
        onEdit={setEditing}
      />
    </>
  );
}
