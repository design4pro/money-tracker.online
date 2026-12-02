import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { BulkActions } from '~/components/bulk-actions';
import { FormError } from '~/components/form-error';
import { SplitsEditor } from '~/components/splits-editor';
import { TransactionFilterBar } from '~/components/transaction-filter-bar';
import { TransactionForm } from '~/components/transaction-form';
import { TransactionsTable } from '~/components/transactions-table';
import { TransferForm } from '~/components/transfer-form';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '~/components/ui/dialog';
import { apiSend } from '~/lib/api-client';
import { listAccountsFn, listCategoriesFn, listPayeesFn, listTagsFn, listTransactionsFn } from '~/server/api';

import type { TransactionDto, TransactionFilters } from '@mt/shared';

/** A hand-typed `?minAmount=10` reaches the router already parsed as a number, so numbers are accepted too. */
const text = (value: unknown) =>
  typeof value === 'number' ? String(value) : typeof value === 'string' && value !== '' ? value : undefined;

/** Reads the URL's search params into filters, ignoring anything malformed. */
function parseFilters(search: Record<string, unknown>): TransactionFilters {
  const type = text(search.type);
  return {
    accountId: text(search.accountId),
    trashed: search.trashed === true || search.trashed === 'true' ? true : undefined,
    from: text(search.from),
    to: text(search.to),
    type: type === 'income' || type === 'expense' ? type : undefined,
    categoryId: text(search.categoryId),
    minAmount: text(search.minAmount),
    maxAmount: text(search.maxAmount),
    q: text(search.q),
    tagId: text(search.tagId),
    payeeId: text(search.payeeId),
    isPlanned:
      search.isPlanned === true || search.isPlanned === 'true'
        ? true
        : search.isPlanned === false || search.isPlanned === 'false'
          ? false
          : undefined,
  };
}

export const Route = createFileRoute('/_app/transactions')({
  validateSearch: parseFilters,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [accounts, categories, tags, payees, page] = await Promise.all([
      listAccountsFn(),
      listCategoriesFn(),
      listTagsFn(),
      listPayeesFn(),
      listTransactionsFn({ data: deps }),
    ]);
    // `loadedAt` resets the table's "load more" state whenever the data is reloaded.
    return { accounts, categories, tags, payees, page, loadedAt: Date.now() };
  },
  head: () => ({ meta: [{ title: 'Transactions - money-tracker.online' }] }),
  component: TransactionsPage,
});

function TransactionsPage() {
  const { accounts, categories, tags, payees, page, loadedAt } = Route.useLoaderData();
  const filters = Route.useSearch();
  const { accountId, trashed } = filters;
  const navigate = Route.useNavigate();
  const router = useRouter();
  const [editing, setEditing] = useState<TransactionDto | null>(null);
  const [transferring, setTransferring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  // Ticked rows belong to the data they were ticked in: a reload or another view clears them.
  useEffect(() => setSelected(new Set()), [loadedAt]);

  const refresh = async () => {
    setEditing(null);
    setTransferring(false);
    await router.invalidate();
  };

  async function move(transaction: TransactionDto, action: 'trash' | 'restore') {
    setError(null);
    try {
      // A transfer leg is trashed and restored together with the other leg.
      const target = transaction.transferId ? `transfers/${transaction.transferId}` : `transactions/${transaction.id}`;
      await apiSend('POST', `/api/${target}/${action}`);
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
          search={{ ...filters, trashed: trashed ? undefined : true }}
          className="text-sm underline underline-offset-4"
        >
          {trashed ? 'Back to transactions' : 'Show trash'}
        </Link>
      </div>
      {trashed ? null : accounts.length === 0 ? (
        <p className="mb-6 text-muted-foreground">Add an account first to record transactions.</p>
      ) : (
        !editing &&
        !transferring && (
          <>
            <TransactionForm
              accounts={accounts}
              categories={categories}
              tags={tags}
              payees={payees}
              defaultAccountId={accountId}
              onDone={refresh}
            />
            {accounts.length > 1 && (
              <Button variant="outline" className="mb-6" onClick={() => setTransferring(true)}>
                Transfer between accounts
              </Button>
            )}
          </>
        )
      )}
      {/* The forms move their own focus into the dialog, so the dialog's default focus is switched off. */}
      <Dialog open={transferring} onOpenChange={(open) => !open && setTransferring(false)}>
        <DialogContent aria-describedby={undefined} onOpenAutoFocus={(event) => event.preventDefault()}>
          <DialogTitle>Transfer between accounts</DialogTitle>
          <TransferForm bare accounts={accounts} onDone={refresh} onCancel={() => setTransferring(false)} />
        </DialogContent>
      </Dialog>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent
          aria-describedby={undefined}
          className="max-w-3xl"
          onOpenAutoFocus={(event) => {
            // Focus the amount once the dialog is open; the row menu that opened it has handed focus back by now.
            event.preventDefault();
            (event.currentTarget as HTMLElement).querySelector<HTMLElement>('[name="amount"]')?.focus();
          }}
        >
          <DialogTitle>Edit transaction</DialogTitle>
          {editing && (
            <>
              <TransactionForm
                bare
                key={editing.id}
                accounts={accounts}
                categories={categories}
                tags={tags}
                payees={payees}
                transaction={editing}
                onDone={refresh}
                onCancel={() => setEditing(null)}
              />
              <SplitsEditor
                key={`splits-${editing.id}`}
                transaction={editing}
                categories={categories}
                onDone={refresh}
              />
            </>
          )}
        </DialogContent>
      </Dialog>
      <TransactionFilterBar
        key={JSON.stringify(filters)}
        accounts={accounts}
        categories={categories}
        tags={tags}
        payees={payees}
        filters={filters}
        onApply={(next) => navigate({ search: next })}
      />
      <FormError message={error} />
      <BulkActions
        key={String(trashed)}
        ids={[...selected]}
        trashed={trashed}
        categories={categories}
        onDone={refresh}
      />
      {/* Keyed by the view and the load time so "load more" state resets when either changes. */}
      <TransactionsTable
        key={`${JSON.stringify(filters)}-${loadedAt}`}
        accounts={accounts}
        categories={categories}
        tags={tags}
        payees={payees}
        initialPage={page}
        filters={filters}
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
