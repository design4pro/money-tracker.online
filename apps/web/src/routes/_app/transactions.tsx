import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { ArrowLeftRight, Plus, ScanSearch, SlidersHorizontal } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActiveFilters, describeFilters, withoutFilter } from '~/components/active-filters';
import { AddToGroupDialog } from '~/components/add-to-group-dialog';
import { BulkActions } from '~/components/bulk-actions';
import { useEditTransfer } from '~/components/edit-transfer-dialog';
import { FindTransferPairDialog } from '~/components/find-transfer-pair-dialog';
import { FindTransfersSheet } from '~/components/find-transfers-sheet';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { useAmountsHidden } from '~/components/hide-amounts';
import { ListSummaryLine, summaryOfSelected } from '~/components/list-summary';
import { useNewTransaction } from '~/components/new-transaction-dialog';
import { RefundsSection } from '~/components/refunds-section';
import { useRemoveFromGroup } from '~/components/remove-from-group';
import { ConfirmDialog } from '~/components/row-actions';
import { SectionNav } from '~/components/section-nav';
import { SplitsEditor } from '~/components/splits-editor';
import { TrackerFigures } from '~/components/tracker-figures';
import { TransactionFilterBar } from '~/components/transaction-filter-bar';
import { TransactionForm } from '~/components/transaction-form';
import { TransactionsTable } from '~/components/transactions-table';
import { TransferForm } from '~/components/transfer-form';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { useUnlinkTransfer } from '~/components/unlink-transfer-dialog';
import { apiSend } from '~/lib/api-client';
import { showsGroupRows } from '~/lib/display-items';
import { TRANSACTIONS_LINKS } from '~/lib/navigation';
import { deleteTransferTitle, listedAsCrossCurrency } from '~/lib/transfers';
import {
  getSettingsFn,
  getTransactionSummaryFn,
  listAccountsFn,
  listCategoriesFn,
  listCurrenciesFn,
  listPayeesFn,
  listRecurringFn,
  listTagsFn,
  listTransactionGroupsFn,
  listTrackersFn,
  listTransactionsFn,
} from '~/server/api';

import { PIVOT_MEASURES, REPORT_GRANULARITIES } from '@mt/shared';
import type { TransactionDto, TransactionFilters } from '@mt/shared';

/** A hand-typed `?minAmount=10` reaches the router already parsed as a number, so numbers are accepted too. */
const text = (value: unknown) =>
  typeof value === 'number' ? String(value) : typeof value === 'string' && value !== '' ? value : undefined;

const flag = (value: unknown) => (value === true || value === 'true' ? true : undefined);

/** Reads the URL's search params into filters, ignoring anything malformed. */
function parseFilters(search: Record<string, unknown>): TransactionFilters {
  const type = text(search.type);
  return {
    accountId: text(search.accountId),
    trashed: flag(search.trashed),
    from: text(search.from),
    to: text(search.to),
    type: type === 'income' || type === 'expense' ? type : undefined,
    categoryId: text(search.categoryId),
    categoryOnly: flag(search.categoryOnly),
    counted: flag(search.counted),
    measure: PIVOT_MEASURES.find((measure) => measure === search.measure),
    netPeriod: REPORT_GRANULARITIES.find((period) => period === search.netPeriod),
    minAmount: text(search.minAmount),
    maxAmount: text(search.maxAmount),
    q: text(search.q),
    tagId: text(search.tagId),
    payeeId: text(search.payeeId),
    groupId: text(search.groupId),
    trackerId: text(search.trackerId),
    isPlanned:
      search.isPlanned === true || search.isPlanned === 'true'
        ? true
        : search.isPlanned === false || search.isPlanned === 'false'
          ? false
          : undefined,
  };
}

export const Route = createFileRoute('/_app/transactions')({
  validateSearch: (search: Record<string, unknown>): TransactionFilters => parseFilters(search),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [
      accounts,
      categories,
      tags,
      payees,
      currencies,
      recurringPayments,
      groups,
      trackers,
      page,
      summary,
      baseCurrencyCode,
    ] = await Promise.all([
      listAccountsFn(),
      listCategoriesFn(),
      listTagsFn(),
      listPayeesFn(),
      listCurrenciesFn(),
      listRecurringFn(),
      // The groups name the badges, the filter chip and the Add to group choices; the list works without them.
      listTransactionGroupsFn().then((list) => list ?? []),
      // The trackers name the filter chip and the Add to tracker choices, and give a tracker's own figures.
      listTrackersFn().then((list) => list ?? []),
      listTransactionsFn({ data: deps }),
      // The trash has no totals.
      deps.trashed ? null : getTransactionSummaryFn({ data: deps }),
      // Without a base currency there is nothing to total in.
      getSettingsFn().then(
        (settings) => settings.baseCurrencyCode,
        () => null,
      ),
    ]);
    // `loadedAt` resets the table's "load more" state whenever the data is reloaded.
    return {
      accounts,
      categories,
      tags,
      payees,
      currencies,
      recurringPayments,
      groups,
      trackers,
      page,
      summary,
      baseCurrencyCode,
      loadedAt: Date.now(),
    };
  },
  head: () => ({ meta: [{ title: 'Transactions - money-tracker.online' }] }),
  component: TransactionsPage,
});

function TransactionsPage() {
  const {
    accounts,
    categories,
    tags,
    payees,
    currencies,
    recurringPayments,
    groups,
    trackers,
    page,
    summary,
    baseCurrencyCode,
    loadedAt,
  } = Route.useLoaderData();
  const filters = Route.useSearch();
  const { trashed } = filters;
  const navigate = Route.useNavigate();
  const router = useRouter();
  // The delete title is stored when the dialog opens; the eye button cannot be pressed while it is open.
  const amountsHidden = useAmountsHidden();
  const [editing, setEditing] = useState<TransactionDto | null>(null);
  const [deletingTransfer, setDeletingTransfer] = useState<{ transferId: string; title: string } | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [transferring, setTransferring] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [findingTransfers, setFindingTransfers] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // The transfer leg whose "Add to group…" is open; the API adds the other leg with it.
  const [grouping, setGrouping] = useState<TransactionDto | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // The row whose "Find transfer pair…" is open.
  const [pairing, setPairing] = useState<TransactionDto | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Every row the table has loaded, so the totals of the ticked rows can be computed here.
  const [loadedItems, setLoadedItems] = useState(page.items);
  const addTransaction = useNewTransaction();
  const noAccounts = !trashed && accounts.length === 0;

  // Ticked rows belong to the data they were ticked in: a reload or another view clears them.
  useEffect(() => setSelected(new Set()), [loadedAt]);

  const selectionSummary = useMemo(
    () => (selected.size > 0 ? summaryOfSelected(loadedItems, selected, filters, categories) : null),
    [loadedItems, selected, filters, categories],
  );

  const chips = describeFilters(filters, { accounts, categories, tags, payees, groups, trackers });
  const tracker = filters.trackerId ? trackers.find((t) => t.id === filters.trackerId) : undefined;

  const applyFilters = (next: TransactionFilters) => navigate({ search: next });

  const unlinkTransfer = useUnlinkTransfer({ onDone: () => refresh() });
  const editTransfer = useEditTransfer({
    accounts,
    onDone: () => refresh(),
    onError: setError,
    onUnlink: unlinkTransfer.open,
  });

  const refresh = async () => {
    setEditing(null);
    editTransfer.close();
    setDeletingTransfer(null);
    setTransferring(false);
    // `sync` resolves once the loaders have finished. Without it the reload runs in the background, a bulk result
    // is announced over the old rows, and the late reload clears the rows ticked since (the `loadedAt` effect).
    await router.invalidate({ sync: true });
  };

  // The API takes the other leg out with the one picked.
  const removeFromGroup = useRemoveFromGroup({
    groups,
    onRemoved: async ({ message, dissolved }) => {
      // A deleted group's filter would list nothing, so the list leaves it.
      if (dissolved && filters.groupId) await navigate({ search: { ...filters, groupId: undefined } });
      else await refresh();
      setMessage(message);
    },
    onError: setError,
  });

  /** A transfer leg opens the whole transfer, so both legs are edited together (`useEditTransfer`). */
  function edit(transaction: TransactionDto, legs: TransactionDto[]) {
    const { transferId } = transaction;
    if (!transferId) return setEditing(transaction);
    setError(null);
    void editTransfer.open(transferId, listedAsCrossCurrency(legs));
  }

  async function deleteTransfer() {
    if (!deletingTransfer?.transferId) return;
    setDeleteError(null);
    setDeletePending(true);
    try {
      await apiSend('DELETE', `/api/transfers/${deletingTransfer.transferId}`);
      await refresh();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setDeletePending(false);
    }
  }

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
      <SectionNav
        label="Transactions"
        links={TRANSACTIONS_LINKS}
        sectionOnly={filters.accountId ? '/transactions' : undefined}
      />
      <div className="mb-4 flex items-center justify-between gap-4">
        <h1 ref={heading} tabIndex={-1} className="text-2xl">
          {trashed ? 'Trash' : 'Transactions'}
        </h1>
        <Button variant="ghost" size="sm" className="-mr-3" asChild>
          {/* The trash holds nothing that counts in statistics, so those filters are left behind. */}
          <Link
            to="/transactions"
            search={{
              ...filters,
              counted: undefined,
              measure: undefined,
              netPeriod: undefined,
              trashed: trashed ? undefined : true,
            }}
          >
            {trashed ? 'Back to transactions' : 'Show trash'}
          </Link>
        </Button>
      </div>

      {noAccounts ? (
        <p className="text-muted-foreground">
          Add an account first to record transactions.{' '}
          <Link to="/accounts" className="text-link underline underline-offset-4">
            Go to accounts
          </Link>
        </p>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {!trashed && (
              // The header's dialog: it starts on the account being viewed.
              <Button variant="outline" onClick={addTransaction}>
                <Plus aria-hidden="true" />
                Add transaction
              </Button>
            )}
            <Button variant="outline" onClick={() => setFiltering(true)}>
              <SlidersHorizontal aria-hidden="true" />
              Filters
              {chips.length > 0 && (
                <Badge variant="secondary" className="tabular-nums">
                  {chips.length}
                  <span className="sr-only"> active</span>
                </Badge>
              )}
            </Button>
            {!trashed && accounts.length > 1 && (
              <Button variant="outline" onClick={() => setTransferring(true)}>
                <ArrowLeftRight aria-hidden="true" />
                Transfer
              </Button>
            )}
            {!trashed && accounts.length > 1 && (
              <Button
                variant="outline"
                onClick={() => {
                  setError(null);
                  setMessage(null);
                  setFindingTransfers(true);
                }}
              >
                <ScanSearch aria-hidden="true" />
                Find transfers
              </Button>
            )}
            <ActiveFilters
              chips={chips}
              onRemove={(key) => applyFilters(withoutFilter(filters, key))}
              onClear={() => applyFilters({ trashed })}
            />
          </div>

          <FormError message={error} />
          {message && (
            <p role="status" className="mb-4 text-sm text-muted-foreground">
              {message}
            </p>
          )}
          <BulkActions
            key={String(trashed)}
            ids={[...selected]}
            rows={loadedItems.filter((item) => selected.has(item.id))}
            trashed={trashed}
            categories={categories}
            groups={groups}
            groupId={filters.groupId}
            trackers={trackers}
            trackerId={filters.trackerId}
            onDissolved={() => navigate({ search: { ...filters, groupId: undefined } })}
            onDone={refresh}
          />
          {!trashed && tracker && <TrackerFigures tracker={tracker} />}
          {!trashed && baseCurrencyCode && (selectionSummary ?? summary) && (
            <ListSummaryLine
              summary={(selectionSummary ?? summary)!}
              currency={baseCurrencyCode}
              selected={selectionSummary !== null}
            />
          )}
          {/* Keyed by the view and the load time so "load more" state resets when either changes. */}
          <TransactionsTable
            key={`${JSON.stringify(filters)}-${loadedAt}`}
            accounts={accounts}
            categories={categories}
            tags={tags}
            payees={payees}
            recurringPayments={recurringPayments}
            groups={groups}
            showGroupRows={showsGroupRows(filters)}
            baseCurrencyCode={baseCurrencyCode}
            initialPage={page}
            onItemsChange={setLoadedItems}
            filters={filters}
            onEdit={trashed ? undefined : edit}
            onTrash={trashed ? undefined : (t) => move(t, 'trash')}
            onFindPair={
              trashed
                ? undefined
                : (t) => {
                    setError(null);
                    setMessage(null);
                    setPairing(t);
                  }
            }
            onUnlink={trashed ? undefined : (t) => t.transferId && unlinkTransfer.open(t.transferId)}
            onAddToGroup={
              trashed
                ? undefined
                : (t) => {
                    setError(null);
                    setMessage(null);
                    setGrouping(t);
                  }
            }
            onRemoveFromGroup={
              trashed
                ? undefined
                : (groupId, t) => {
                    setError(null);
                    setMessage(null);
                    removeFromGroup.remove(groupId, [t.id]);
                  }
            }
            onRestore={trashed ? (t) => move(t, 'restore') : undefined}
            onDeleteTransfer={
              trashed
                ? (t, legs) => {
                    if (!t.transferId) return;
                    setDeleteError(null);
                    setDeletingTransfer({
                      transferId: t.transferId,
                      title: deleteTransferTitle(
                        legs,
                        (id) => accounts.find((account) => account.id === id)?.name ?? id,
                        { amountsHidden },
                      ),
                    });
                  }
                : undefined
            }
            emptyText={
              trashed ? 'The trash is empty.' : chips.length > 0 ? 'No transactions match these filters.' : undefined
            }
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
      )}

      <FormDialog open={filtering} onClose={() => setFiltering(false)} title="Filter transactions" wide>
        <TransactionFilterBar
          key={JSON.stringify(filters)}
          accounts={accounts}
          categories={categories}
          tags={tags}
          payees={payees}
          filters={filters}
          onApply={(next) => {
            setFiltering(false);
            void applyFilters(next);
          }}
        />
      </FormDialog>
      <FormDialog open={transferring} onClose={() => setTransferring(false)} title="Transfer between accounts">
        <TransferForm bare accounts={accounts} onDone={refresh} onCancel={() => setTransferring(false)} />
      </FormDialog>
      <FindTransfersSheet
        open={findingTransfers}
        accounts={accounts}
        onClose={() => setFindingTransfers(false)}
        returnFocus={heading}
        onLinked={refresh}
      />
      <FindTransferPairDialog
        transaction={pairing}
        accounts={accounts}
        onClose={() => setPairing(null)}
        returnFocus={heading}
        // The list reloads before the dialog closes, so focus does not return to a row that is about to be replaced.
        onLinked={async (linked) => {
          await refresh();
          // Closed and opened again on another row while the link was in flight, the dialog stays open.
          setPairing((current) => (current?.id === linked.id ? null : current));
          setMessage('Linked as a transfer.');
        }}
      />
      <AddToGroupDialog
        open={grouping !== null}
        onClose={() => setGrouping(null)}
        ids={grouping ? [grouping.id] : []}
        groups={groups}
        onAdded={async (text) => {
          await refresh();
          setMessage(text);
        }}
      />
      {removeFromGroup.dialog}
      {editTransfer.dialog}
      {unlinkTransfer.dialog}
      <ConfirmDialog
        open={deletingTransfer !== null}
        title={deletingTransfer?.title ?? ''}
        confirmLabel="Delete transfer"
        pending={deletePending}
        error={deleteError}
        onConfirm={() => void deleteTransfer()}
        onCancel={() => setDeletingTransfer(null)}
      >
        <p>Both legs are removed. This cannot be undone.</p>
      </ConfirmDialog>
      <FormDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title="Edit transaction"
        wide
        returnFocus={heading}
      >
        {editing && (
          <>
            <TransactionForm
              bare
              key={editing.id}
              accounts={accounts}
              categories={categories}
              tags={tags}
              payees={payees}
              currencies={currencies}
              transaction={editing}
              // The list reloads before the dialog closes, so focus goes to the heading, not to a replaced row.
              onDone={async () => {
                await router.invalidate({ sync: true });
                setEditing(null);
              }}
              onCancel={() => setEditing(null)}
            />
            <SplitsEditor key={`splits-${editing.id}`} transaction={editing} categories={categories} onDone={refresh} />
            <RefundsSection
              key={`refunds-${editing.id}`}
              transaction={editing}
              accounts={accounts}
              // The dialog stays open; only the rows behind it reload.
              onChanged={() => router.invalidate({ sync: true })}
            />
          </>
        )}
      </FormDialog>
    </>
  );
}
