import { Money } from '~/components/money';
import { formatDate } from '~/lib/format';
import { noteLabel } from '~/lib/transfers';

import type { TransactionDto } from '@mt/shared';

type Side = Pick<TransactionDto, 'note' | 'time' | 'amount' | 'currencyCode' | 'type'>;

/**
 * A transaction as one side of a pair (a transfer, a refund link), as text: its note, date and account, and its amount.
 */
export function TransferSide({ transaction, account }: { transaction: Side; account: string }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <span className="font-medium wrap-anywhere" title={transaction.note ?? undefined}>
        {noteLabel(transaction)}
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
export function transferSideName(transaction: Side, account: string): string {
  return `${noteLabel(transaction)}, ${account}, ${formatDate(transaction.time)}`;
}
