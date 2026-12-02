import { useState } from 'react';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { listTransactionsFn } from '~/server/api';

import {
  categoryPath,
  type AccountDto,
  type CategoryDto,
  type TransactionDto,
  type PayeeDto,
  type TagDto,
  type TransactionFilters,
  type TransactionPageDto,
} from '@mt/shared';

/** Names a row for assistive technology: its note, or its id when there is none. */
const label = (transaction: TransactionDto) => transaction.note ?? transaction.id;

interface Props {
  accounts: AccountDto[];
  categories: CategoryDto[];
  /** Names the tag ids of each row; the column is hidden when empty. */
  tags?: TagDto[];
  /** Names the payee of each row; the column is hidden when empty. */
  payees?: PayeeDto[];
  initialPage: TransactionPageDto;
  /** The filters `initialPage` was loaded with; further pages are loaded with the same ones. */
  filters?: TransactionFilters;
  /** Each handler adds its button to every row. */
  onEdit?: (transaction: TransactionDto) => void;
  onTrash?: (transaction: TransactionDto) => void;
  onRestore?: (transaction: TransactionDto) => void;
  emptyText?: string;
  /** Adds a checkbox column; the owner keeps the selected ids. */
  selection?: {
    selected: ReadonlySet<string>;
    onToggle: (id: string) => void;
    onToggleAll: (ids: string[], checked: boolean) => void;
  };
  /** Fetches the next page; injectable so the component can be tested without a server. */
  loadPage?: (input: TransactionFilters & { cursor: string }) => Promise<TransactionPageDto>;
}

export function TransactionsTable({
  accounts,
  categories,
  tags = [],
  payees = [],
  initialPage,
  filters = {},
  onEdit,
  onTrash,
  onRestore,
  emptyText = 'No transactions yet.',
  selection,
  loadPage = (data) => listTransactionsFn({ data }),
}: Props) {
  const [items, setItems] = useState(initialPage.items);
  const [nextCursor, setNextCursor] = useState(initialPage.nextCursor);
  const [loading, setLoading] = useState(false);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
  const categoryNames = new Map(categories.map((category) => [category.id, categoryPath(category.id, categories)]));
  const payeeNames = new Map(payees.map((payee) => [payee.id, payee.name]));
  const tagNames = new Map(tags.map((tag) => [tag.id, tag.name]));
  const selectable = items.filter((t) => !t.transferId);
  const hasActions = Boolean(onEdit || onTrash || onRestore);

  async function loadMore() {
    if (!nextCursor) return;
    setLoading(true);
    try {
      const page = await loadPage({ ...filters, cursor: nextCursor });
      setItems((current) => [...current, ...page.items]);
      setNextCursor(page.nextCursor);
    } finally {
      setLoading(false);
    }
  }

  if (items.length === 0) return <p className="text-muted-foreground">{emptyText}</p>;

  return (
    <>
      <Table aria-label="Transactions">
        <TableHeader>
          <TableRow>
            {selection && (
              <TableHead scope="col" className="w-10">
                <input
                  type="checkbox"
                  aria-label="Select all transactions on this page"
                  className="size-5"
                  checked={selectable.length > 0 && selectable.every((t) => selection.selected.has(t.id))}
                  onChange={(event) =>
                    selection.onToggleAll(
                      selectable.map((t) => t.id),
                      event.target.checked,
                    )
                  }
                />
              </TableHead>
            )}
            <TableHead scope="col">Date</TableHead>
            <TableHead scope="col">Account</TableHead>
            <TableHead scope="col">Category</TableHead>
            <TableHead scope="col">Note</TableHead>
            {payees.length > 0 && <TableHead scope="col">Payee</TableHead>}
            {tags.length > 0 && <TableHead scope="col">Tags</TableHead>}
            <TableHead scope="col" className="text-right">
              Amount
            </TableHead>
            {hasActions && (
              <TableHead scope="col">
                <span className="sr-only">Actions</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((transaction) => (
            <TableRow key={transaction.id}>
              {selection && (
                <TableCell>
                  {/* Transfer legs only change together, so bulk actions never include them. */}
                  {!transaction.transferId && (
                    <input
                      type="checkbox"
                      aria-label={`Select transaction ${label(transaction)}`}
                      className="size-5"
                      checked={selection.selected.has(transaction.id)}
                      onChange={() => selection.onToggle(transaction.id)}
                    />
                  )}
                </TableCell>
              )}
              <TableCell>
                <time dateTime={transaction.time}>{new Date(transaction.time).toLocaleDateString()}</time>
              </TableCell>
              <TableCell>{accountNames.get(transaction.accountId) ?? transaction.accountId}</TableCell>
              <TableCell>
                {transaction.splits.length > 0
                  ? `Split: ${transaction.splits.map((s) => (s.categoryId && categoryNames.get(s.categoryId)) || 'No category').join(', ')}`
                  : (transaction.categoryId && categoryNames.get(transaction.categoryId)) || ''}
              </TableCell>
              <TableCell>
                {transaction.transferId && <span className="text-muted-foreground">Transfer </span>}
                {transaction.note ?? ''}
              </TableCell>
              {payees.length > 0 && (
                <TableCell>{(transaction.payeeId && payeeNames.get(transaction.payeeId)) || ''}</TableCell>
              )}
              {tags.length > 0 && (
                <TableCell>
                  {transaction.tagIds
                    .map((tagId) => tagNames.get(tagId))
                    .filter(Boolean)
                    .join(', ')}
                </TableCell>
              )}
              {/* The API stores amounts as positive decimals; the type carries the direction. */}
              <TableCell className="text-right">
                <Money
                  amount={transaction.amount}
                  currency={transaction.currencyCode}
                  flow={transaction.type === 'expense' ? 'out' : 'in'}
                />
              </TableCell>
              {hasActions && (
                <TableCell className="whitespace-nowrap">
                  {onEdit && !transaction.transferId && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onEdit(transaction)}
                      aria-label={`Edit transaction ${label(transaction)}`}
                    >
                      Edit
                    </Button>
                  )}
                  {onTrash && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onTrash(transaction)}
                      aria-label={`Trash transaction ${label(transaction)}`}
                    >
                      Trash
                    </Button>
                  )}
                  {onRestore && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onRestore(transaction)}
                      aria-label={`Restore transaction ${label(transaction)}`}
                    >
                      Restore
                    </Button>
                  )}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {nextCursor && (
        <div className="mt-4 flex justify-center">
          <Button variant="outline" onClick={loadMore} disabled={loading}>
            {loading ? 'Loading...' : 'Load more'}
          </Button>
        </div>
      )}
    </>
  );
}
