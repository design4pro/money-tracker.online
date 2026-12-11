import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { FormError } from '~/components/form-error';
import { Money } from '~/components/money';
import { RefundPicker } from '~/components/refund-picker';
import { TransferSide, transferSideName } from '~/components/transfer-side';
import { Button } from '~/components/ui/button';
import { Skeleton } from '~/components/ui/skeleton';
import { apiGet, apiSend } from '~/lib/api-client';

import type { AccountDto, TransactionDto, TransactionRefundLinkDto } from '@mt/shared';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

/** The refund links of a saved transaction: what refunds it, or what it refunds. */
export function RefundsSection({
  transaction,
  accounts,
  onChanged,
}: {
  transaction: TransactionDto;
  accounts: AccountDto[];
  /** Called after a link is added or removed, so the rows behind can reload. */
  onChanged: () => void | Promise<void>;
}) {
  const headingId = useId();
  const [links, setLinks] = useState<TransactionRefundLinkDto[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [removing, setRemoving] = useState(false);
  const [picking, setPicking] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
  const income = transaction.type === 'income';

  /** Only the newest request may fill the list. */
  const latest = useRef(0);
  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const found = await apiGet<TransactionRefundLinkDto[]>(`/api/transactions/${transaction.id}/refund-links`);
      if (request !== latest.current) return;
      setLinks(found);
      setLoadError(null);
    } catch (e) {
      if (request === latest.current) setLoadError(message(e));
    }
  }, [transaction.id]);

  useEffect(() => void load(), [load]);

  async function remove(linkId: string) {
    if (removing) return;
    setRemoving(true);
    setRemoveError(null);
    setStatus('');
    try {
      await apiSend('DELETE', `/api/refund-links/${linkId}`);
      // The pressed button goes away with its link, so focus moves first.
      addButton.current?.focus();
      setLinks((current) => current?.filter((link) => link.id !== linkId) ?? null);
      setStatus('Refund link removed.');
      await Promise.all([load(), onChanged()]);
    } catch (e) {
      setRemoveError(message(e));
    } finally {
      setRemoving(false);
    }
  }

  function linked() {
    setPicking(false);
    setRemoveError(null);
    setStatus('Refund linked.');
    void Promise.all([load(), onChanged()]);
  }

  return (
    <section aria-labelledby={headingId} className="grid min-w-0 gap-3 border-t pt-4">
      <h3 id={headingId} className="text-lg font-semibold">
        Refunds
      </h3>
      <FormError message={loadError} />
      <FormError message={removeError} />
      {!links ? (
        !loadError && (
          <div aria-busy="true">
            <span className="sr-only">Loading refunds…</span>
            <Skeleton className="h-14" />
          </div>
        )
      ) : links.length === 0 ? (
        <p className="text-sm text-muted-foreground">No refunds linked.</p>
      ) : (
        <ul aria-label="Linked refunds" className="grid min-w-0 divide-y rounded-lg ring-1 ring-foreground/10">
          {links.map((link) => {
            const isRefund = link.refundId === transaction.id;
            const counterpart = { ...link.counterpart, type: income ? 'expense' : 'income' } as const;
            const account = accountNames.get(counterpart.accountId) ?? counterpart.accountId;
            // A share is in the refund's currency, whichever side this transaction is.
            const share = (
              <Money amount={link.share} currency={isRefund ? transaction.currencyCode : counterpart.currencyCode} />
            );
            return (
              <li key={link.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2.5">
                <div className="grid min-w-0 gap-0.5">
                  <TransferSide transaction={counterpart} account={account} />
                  <span className="text-sm wrap-anywhere">
                    {isRefund ? <>{share} of this refunds it</> : <>Refunds {share} of this</>}
                  </span>
                </div>
                {/* `aria-disabled`, not `disabled`, so the button keeps focus while the request runs. */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-disabled={removing}
                  aria-label={`Remove refund link: ${transferSideName(counterpart, account)}`}
                  onClick={() => void remove(link.id)}
                >
                  Remove
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {/* A live region without the status role, which in this dialog names the split's running total. */}
      <p aria-live="polite" className="sr-only">
        {status}
      </p>
      <Button
        ref={addButton}
        type="button"
        variant="outline"
        className="justify-self-start"
        onClick={() => {
          setStatus('');
          setPicking(true);
        }}
      >
        {income ? 'This refunds…' : 'Add a refund…'}
      </Button>
      <RefundPicker
        open={picking}
        onClose={() => setPicking(false)}
        transaction={transaction}
        accounts={accounts}
        onLinked={linked}
      />
    </section>
  );
}
