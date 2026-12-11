import { useEffect, useState, type RefObject } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Skeleton } from '~/components/ui/skeleton';
import { apiGet, apiSend } from '~/lib/api-client';
import { formatDate } from '~/lib/format';
import { shortenNote } from '~/lib/transfers';

import type { AccountDto, TransactionDto } from '@mt/shared';

interface Props {
  accounts: AccountDto[];
  /** Called once `transaction` is linked; the dialog stays as it is until the owner closes it. */
  onLinked: (transaction: TransactionDto) => void | Promise<void>;
}

/**
 * Lists the transactions that could be the other leg of a transfer with `transaction`, best first as the API orders
 * them, and links the one picked. It is open while `transaction` is set.
 */
export function FindTransferPairDialog({
  transaction,
  onClose,
  returnFocus,
  ...props
}: Props & {
  transaction: TransactionDto | null;
  onClose: () => void;
  /** Where focus goes on close when the row it was opened from is gone. */
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  // The last row stays on screen while the dialog fades out.
  const [shown, setShown] = useState(transaction);
  if (transaction && transaction !== shown) setShown(transaction);
  return (
    <FormDialog
      open={transaction !== null}
      onClose={onClose}
      returnFocus={returnFocus}
      anchor="top"
      title="Find transfer pair"
      description={
        shown?.note
          ? `Pick the other side of the transfer for "${shortenNote(shown.note)}".`
          : 'Pick the other side of the transfer.'
      }
    >
      {shown && <Candidates key={shown.id} transaction={shown} {...props} />}
    </FormDialog>
  );
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

function Candidates({ transaction, accounts, onLinked }: Props & { transaction: TransactionDto }) {
  const [candidates, setCandidates] = useState<TransactionDto[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));

  useEffect(() => {
    let stale = false;
    const query = new URLSearchParams({ transactionId: transaction.id });
    apiGet<TransactionDto[]>(`/api/transfers/recommendations?${query}`).then(
      (found) => !stale && setCandidates(found),
      (e: unknown) => !stale && setLoadError(message(e)),
    );
    return () => {
      stale = true;
    };
  }, [transaction.id]);

  async function link(candidate: TransactionDto) {
    if (pending) return;
    setPending(true);
    setLinkError(null);
    const [expense, income] = transaction.type === 'expense' ? [transaction, candidate] : [candidate, transaction];
    try {
      await apiSend('POST', '/api/transfers/link', { expenseId: expense.id, incomeId: income.id });
      await onLinked(transaction);
    } catch (e) {
      setLinkError(message(e));
      setPending(false);
    }
  }

  if (loadError) return <FormError message={loadError} />;
  if (!candidates) {
    return (
      <div role="status" className="grid gap-2">
        <span className="sr-only">Looking for transfer suggestions…</span>
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
    );
  }
  if (candidates.length === 0) {
    return (
      <p role="status" className="text-muted-foreground">
        No transfer suggestions: nothing on another account is close in amount and date. To link two other transactions,
        tick both and choose “Link as transfer”.
      </p>
    );
  }
  return (
    <div className="grid min-w-0 gap-3">
      <FormError message={linkError} />
      <ul aria-label="Transfer suggestions" className="grid min-w-0 divide-y rounded-lg ring-1 ring-foreground/10">
        {candidates.map((candidate) => {
          const note = candidate.note ? shortenNote(candidate.note) : 'No note';
          const account = accountNames.get(candidate.accountId) ?? candidate.accountId;
          const date = formatDate(candidate.time);
          return (
            <li key={candidate.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2.5">
              <div className="grid min-w-0 gap-0.5">
                <span className="font-medium wrap-anywhere" title={candidate.note ?? undefined}>
                  {note}
                </span>
                <span className="text-caption text-muted-foreground wrap-anywhere">
                  <time dateTime={candidate.time} className="whitespace-nowrap">
                    {date}
                  </time>{' '}
                  · {account}
                </span>
                <Money
                  amount={candidate.amount}
                  currency={candidate.currencyCode}
                  flow={candidate.type === 'expense' ? 'out' : 'in'}
                  className="font-medium"
                />
              </div>
              {/* `aria-disabled`, not `disabled`, so the button keeps focus while the pair is linked. */}
              <Button
                variant="outline"
                className="aria-disabled:cursor-default aria-disabled:opacity-50"
                aria-label={`Link ${note}, ${account}, ${date}`}
                aria-disabled={pending}
                onClick={() => void link(candidate)}
              >
                Link
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
