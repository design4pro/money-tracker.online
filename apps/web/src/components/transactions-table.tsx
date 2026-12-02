import { useState } from 'react';
import { Button } from '~/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { formatMoney } from '~/lib/money';
import { cn } from '~/lib/utils';
import { listTransactionsFn } from '~/server/api';

import type { AccountDto, TransactionDto, TransactionPageDto } from '@mt/shared';

interface Props {
  accounts: AccountDto[];
  initialPage: TransactionPageDto;
  accountId?: string;
  /** Shows an Edit button per row when given. */
  onEdit?: (transaction: TransactionDto) => void;
  /** Fetches the next page; injectable so the component can be tested without a server. */
  loadPage?: (input: { accountId?: string; cursor: string }) => Promise<TransactionPageDto>;
}

export function TransactionsTable({
  accounts,
  initialPage,
  accountId,
  onEdit,
  loadPage = (data) => listTransactionsFn({ data }),
}: Props) {
  const [items, setItems] = useState(initialPage.items);
  const [nextCursor, setNextCursor] = useState(initialPage.nextCursor);
  const [loading, setLoading] = useState(false);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));

  async function loadMore() {
    if (!nextCursor) return;
    setLoading(true);
    try {
      const page = await loadPage({ accountId, cursor: nextCursor });
      setItems((current) => [...current, ...page.items]);
      setNextCursor(page.nextCursor);
    } finally {
      setLoading(false);
    }
  }

  if (items.length === 0) return <p className="text-muted-foreground">No transactions yet.</p>;

  return (
    <>
      <Table aria-label="Transactions">
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Date</TableHead>
            <TableHead scope="col">Account</TableHead>
            <TableHead scope="col">Note</TableHead>
            <TableHead scope="col" className="text-right">
              Amount
            </TableHead>
            {onEdit && (
              <TableHead scope="col">
                <span className="sr-only">Actions</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((transaction) => (
            <TableRow key={transaction.id}>
              <TableCell>
                <time dateTime={transaction.time}>{new Date(transaction.time).toLocaleDateString()}</time>
              </TableCell>
              <TableCell>{accountNames.get(transaction.accountId) ?? transaction.accountId}</TableCell>
              <TableCell>{transaction.note ?? ''}</TableCell>
              {/* The API stores amounts as positive decimals; the type carries the direction. */}
              <TableCell
                className={cn('text-right tabular-nums', transaction.type === 'expense' && 'text-destructive')}
              >
                {transaction.type === 'expense' ? '-' : ''}
                {formatMoney({ amount: transaction.amount, currency: transaction.currencyCode })}
              </TableCell>
              {onEdit && (
                <TableCell>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onEdit(transaction)}
                    aria-label={`Edit transaction ${transaction.note ?? transaction.id}`}
                  >
                    Edit
                  </Button>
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
