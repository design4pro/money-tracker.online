import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { BulkActions } from '~/components/bulk-actions';
import { FormError } from '~/components/form-error';
import { TransactionForm } from '~/components/transaction-form';
import { TransactionsTable } from '~/components/transactions-table';
import { Select } from '~/components/ui/select';
import { apiSend } from '~/lib/api-client';
import { listAccountsFn, listCategoriesFn, listTransactionsFn } from '~/server/api';

import type { TransactionDto } from '@mt/shared';

export const Route = createFileRoute('/_app/transactions')({
  validateSearch: (search: Record<string, unknown>): { accountId?: string; trashed?: true } => ({
    accountId: typeof search.accountId === 'string' ? search.accountId : undefined,
    trashed: search.trashed === true || search.trashed === 'true' ? true : undefined,
  }),
  loaderDeps: ({ search }) => ({ accountId: search.accountId, trashed: search.trashed }),
  loader: async ({ deps }) => {
    const [accounts, categories, page] = await Promise.all([
      listAccountsFn(),
      listCategoriesFn(),
      listTransactionsFn({ data: deps }),
    ]);
    // `loadedAt` resets the table's "load more" state whenever the data is reloaded.
    return { accounts, categories, page, loadedAt: Date.now() };
  },
  head: () => ({ meta: [{ title: 'Transactions - money-tracker.online' }] }),
  component: TransactionsPage,
});

function TransactionsPage() {
  const { accounts, categories, page, loadedAt } = Route.useLoaderData();
  const { accountId, trashed } = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const [editing, setEditing] = useState<TransactionDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  // Ticked rows belong to the data they were ticked in: a reload or another view clears them.
  useEffect(() => setSelected(new Set()), [loadedAt]);

  const refresh = async () => {
    setEditing(null);
    await router.invalidate();
  };

  async function move(transaction: TransactionDto, action: 'trash' | 'restore') {
    setError(null);
    try {
      await apiSend('POST', `/api/transactions/${transaction.id}/${action}`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    }
  }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{trashed ? 'Trash' : 'Transactions'}</h1>
        <Link
          to="/transactions"
          search={{ accountId, trashed: trashed ? undefined : true }}
          className="text-sm underline underline-offset-4"
        >
          {trashed ? 'Back to transactions' : 'Show trash'}
        </Link>
      </div>
      {trashed ? null : accounts.length === 0 ? (
        <p className="mb-6 text-muted-foreground">Add an account first to record transactions.</p>
      ) : editing ? (
        <TransactionForm
          key={editing.id}
          accounts={accounts}
          categories={categories}
          transaction={editing}
          onDone={refresh}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <TransactionForm accounts={accounts} categories={categories} defaultAccountId={accountId} onDone={refresh} />
      )}
      <div className="mb-4 flex items-center gap-2">
        <label htmlFor="account-filter" className="text-sm font-medium">
          Filter by account
        </label>
        <Select
          id="account-filter"
          className="w-auto"
          value={accountId ?? ''}
          onChange={(event) => navigate({ search: { accountId: event.target.value || undefined, trashed } })}
        >
          <option value="">All accounts</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </Select>
      </div>
      <FormError message={error} />
      {selected.size > 0 && (
        <BulkActions ids={[...selected]} trashed={trashed} categories={categories} onDone={refresh} />
      )}
      {/* Keyed by the view and the load time so "load more" state resets when either changes. */}
      <TransactionsTable
        key={`${accountId ?? 'all'}-${trashed ? 'trash' : 'live'}-${loadedAt}`}
        accounts={accounts}
        categories={categories}
        initialPage={page}
        accountId={accountId}
        trashed={trashed}
        onEdit={trashed ? undefined : setEditing}
        onTrash={trashed ? undefined : (t) => move(t, 'trash')}
        onRestore={trashed ? (t) => move(t, 'restore') : undefined}
        emptyText={trashed ? 'The trash is empty.' : undefined}
        selection={{
          selected,
          onToggle: (id) =>
            setSelected((current) => {
              const next = new Set(current);
              if (!next.delete(id)) next.add(id);
              return next;
            }),
          onToggleAll: (ids, checked) =>
            setSelected((current) => {
              const next = new Set(current);
              ids.forEach((id) => (checked ? next.add(id) : next.delete(id)));
              return next;
            }),
        }}
      />
    </>
  );
}
