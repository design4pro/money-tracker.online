import { Money } from '~/components/money';
import { formatDate } from '~/lib/format';
import { shortenNote } from '~/lib/transfers';

import type { TransactionDto } from '@mt/shared';

/** A transaction offered as one side of a transfer, as text: its note, date and account, and its amount. */
export function TransferSide({ transaction, account }: { transaction: TransactionDto; account: string }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <span className="font-medium wrap-anywhere" title={transaction.note ?? undefined}>
        {transaction.note ? shortenNote(transaction.note) : 'No note'}
      </span>
      <span className="text-caption text-muted-foreground wrap-anywhere">
        <time dateTime={transaction.time} className="whitespace-nowrap">
          {formatDate(transaction.time)}
        </time>{' '}
        · {account}
      </span>
      <Money
        amount={transaction.amount}
        currency={transaction.currencyCode}
        flow={transaction.type === 'expense' ? 'out' : 'in'}
        className="font-medium"
      />
    </div>
  );
}

/** What tells one offered transaction from another in a button's name: "Arrived, Savings, 3 May 2026". */
export function transferSideName(transaction: TransactionDto, account: string): string {
  const note = transaction.note ? shortenNote(transaction.note) : 'No note';
  return `${note}, ${account}, ${formatDate(transaction.time)}`;
}
