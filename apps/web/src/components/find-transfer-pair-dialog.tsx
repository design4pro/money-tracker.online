import { useEffect, useState, type RefObject } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { SuggestionActions, useNotATransfer } from '~/components/not-a-transfer';
import { TransferSide, transferSideName } from '~/components/transfer-side';
import { Skeleton } from '~/components/ui/skeleton';
import { apiGet, apiSend } from '~/lib/api-client';
import { pairKey } from '~/lib/transfer-suggestions';
import { shortenNote } from '~/lib/transfers';

import type { AccountDto, TransactionDto } from '@mt/shared';

interface Props {
  accounts: AccountDto[];
  /** Called once `transaction` is linked; the dialog stays as it is until the owner closes it. */
  onLinked: (transaction: TransactionDto) => void | Promise<void>;
}

/**
 * Lists the transactions that could be the other leg of a transfer with `transaction`, best first as the API orders
 * them. The one picked is linked; any of them can be marked as not a transfer. It is open while `transaction` is set.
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
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { dismissed, dismiss, notice, toaster } = useNotATransfer();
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

  /** The pair `transaction` would make with `candidate`, expense first. */
  const pairWith = (candidate: TransactionDto): [expenseId: string, incomeId: string] =>
    transaction.type === 'expense' ? [transaction.id, candidate.id] : [candidate.id, transaction.id];

  async function link(candidate: TransactionDto) {
    if (pending) return;
    setPending(true);
    setSaveError(null);
    const [expenseId, incomeId] = pairWith(candidate);
    try {
      await apiSend('POST', '/api/transfers/link', { expenseId, incomeId });
      await onLinked(transaction);
    } catch (e) {
      setSaveError(message(e));
      setPending(false);
    }
  }

  async function notATransfer(candidate: TransactionDto) {
    if (pending) return;
    setPending(true);
    setSaveError(null);
    try {
      await dismiss(...pairWith(candidate));
    } catch (e) {
      setSaveError(message(e));
    } finally {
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
  const shown = candidates.filter((candidate) => !dismissed.has(pairKey(...pairWith(candidate))));
  return (
    <div className="grid min-w-0 gap-3">
      {notice}
      <FormError message={saveError} />
      {shown.length === 0 ? (
        <p role="status" className="text-muted-foreground">
          No transfer suggestions: nothing else on another account is close in amount and date. To link two other
          transactions, tick both and choose “Link as transfer”.
        </p>
      ) : (
        <ul aria-label="Transfer suggestions" className="grid min-w-0 divide-y rounded-lg ring-1 ring-foreground/10">
          {shown.map((candidate) => {
            const account = accountNames.get(candidate.accountId) ?? candidate.accountId;
            return (
              <li key={candidate.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2.5">
                <TransferSide transaction={candidate} account={account} />
                <SuggestionActions
                  linkLabel={`Link ${transferSideName(candidate, account)}`}
                  dismissLabel={`Not a transfer: ${transferSideName(candidate, account)}`}
                  pending={pending}
                  onLink={() => void link(candidate)}
                  onDismiss={() => void notATransfer(candidate)}
                />
              </li>
            );
          })}
        </ul>
      )}
      {toaster}
    </div>
  );
}
