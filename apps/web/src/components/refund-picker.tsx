import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { TransferSide } from '~/components/transfer-side';
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from '~/components/ui/command';
import { Field, FieldDescription, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { apiGet, apiSend } from '~/lib/api-client';
import { shortenNote } from '~/lib/transfers';

import { transactionQuery } from '@mt/shared';
import type { AccountDto, TransactionDto, TransactionPageDto } from '@mt/shared';

/** Waits for the typing in the note search to pause before asking, in milliseconds. */
const SEARCH_DELAY = 250;

interface Props {
  /** The saved transaction the link is added to: an income is the refund, an expense is what gets refunded. */
  transaction: TransactionDto;
  accounts: AccountDto[];
  /** Called once the link is saved. */
  onLinked: () => void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

/**
 * Picks the other side of a refund link: the API's recommendations to begin with, any row found by its note once
 * something is typed. Choosing one saves the link; a refusal keeps the picker open and says why.
 */
export function RefundPicker({
  open,
  onClose,
  returnFocus,
  ...props
}: Props & { open: boolean; onClose: () => void; returnFocus: RefObject<HTMLElement | null> }) {
  const { transaction } = props;
  const note = transaction.note ? `"${shortenNote(transaction.note)}"` : 'this transaction';
  const search = useRef<HTMLInputElement>(null);
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      returnFocus={returnFocus}
      anchor="top"
      title={transaction.type === 'income' ? 'This refunds' : 'Add a refund'}
      description={
        transaction.type === 'income' ? `Pick the purchase that ${note} refunds.` : `Pick the refund of ${note}.`
      }
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        search.current?.focus();
      }}
    >
      <Choices searchRef={search} {...props} />
    </FormDialog>
  );
}

function Choices({
  transaction,
  accounts,
  onLinked,
  searchRef,
}: Props & { searchRef: RefObject<HTMLInputElement | null> }) {
  const id = useId();
  const income = transaction.type === 'income';
  const [amount, setAmount] = useState('');
  const [search, setSearch] = useState('');
  const q = search.trim();
  const path = q
    ? `/api/transactions?${transactionQuery({ q, type: income ? 'expense' : 'income', isPlanned: false })}`
    : `/api/refund-links/recommendations?${new URLSearchParams({
        transactionId: transaction.id,
        role: income ? 'refund' : 'original',
      })}`;
  /** The rows on screen and the request they answer. */
  const [result, setResult] = useState<{ path: string; rows: TransactionDto[]; more: boolean } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
  // Rows of an earlier request are not offered under the new one.
  const current = result?.path === path ? result : null;

  useEffect(() => {
    let stale = false;
    setLoadError(null);
    const timer = setTimeout(
      () => {
        apiGet<TransactionDto[] | TransactionPageDto>(path).then(
          (found) => {
            if (stale) return;
            if (Array.isArray(found)) return setResult({ path, rows: found, more: false });
            // A transfer leg can never be linked.
            const rows = found.items.filter((row) => !row.transferId && row.id !== transaction.id);
            setResult({ path, rows, more: found.nextCursor !== null });
          },
          (e: unknown) => !stale && setLoadError(message(e)),
        );
      },
      q ? SEARCH_DELAY : 0,
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [path, q, transaction.id]);

  async function pick(other: TransactionDto) {
    if (pending) return;
    setPending(true);
    setSaveError(null);
    try {
      await apiSend('POST', '/api/refund-links', {
        originalId: income ? other.id : transaction.id,
        refundId: income ? transaction.id : other.id,
        ...(amount.trim() && { amount: amount.trim() }),
      });
      onLinked();
    } catch (e) {
      setSaveError(message(e));
    } finally {
      setPending(false);
    }
  }

  const empty = q ? 'No notes match.' : 'No suggestions. Search by note to find it.';
  return (
    <div className="grid min-w-0 gap-3">
      <Field>
        <FieldLabel htmlFor={`${id}-amount`}>Partial amount (optional)</FieldLabel>
        <Input
          id={`${id}-amount`}
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          aria-describedby={`${id}-amount-hint`}
        />
        <FieldDescription id={`${id}-amount-hint`}>
          In {income ? transaction.currencyCode : 'the refund’s currency'}. Leave empty to link the whole refund.
        </FieldDescription>
      </Field>
      <FormError message={saveError} />
      <Command shouldFilter={false} label="Search notes" className="h-auto min-w-0 border">
        <CommandInput
          ref={searchRef}
          value={search}
          onValueChange={setSearch}
          maxLength={200}
          placeholder="Search notes"
        />
        <CommandList label={q ? 'Matching notes' : 'Suggested'} className="max-h-[min(18rem,40dvh)]">
          {current && current.rows.length > 0 && (
            <CommandGroup heading={q ? 'Matching notes' : 'Suggested'}>
              {current.rows.map((row) => (
                <CommandItem key={row.id} value={row.id} onSelect={() => void pick(row)}>
                  <TransferSide transaction={row} account={accountNames.get(row.accountId) ?? row.accountId} />
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
        <p role="status" className="px-3 py-2 text-sm text-muted-foreground empty:hidden">
          {pending
            ? 'Linking…'
            : !current
              ? !loadError && 'Loading…'
              : current.rows.length === 0
                ? empty
                : current.more && 'Only the newest matches are listed. Type more of the note to narrow them.'}
        </p>
      </Command>
      <FormError message={loadError} />
    </div>
  );
}
