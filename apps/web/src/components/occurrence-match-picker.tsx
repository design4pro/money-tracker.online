import { useEffect, useId, useRef, useState } from 'react';
import { FormError } from '~/components/form-error';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '~/components/ui/dialog';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Skeleton } from '~/components/ui/skeleton';
import { useDialogEscape } from '~/hooks/use-dialog-escape';
import { apiGet } from '~/lib/api-client';
import { formatDate } from '~/lib/format';
import { shortenNote } from '~/lib/transfers';
import { addDays } from '~/lib/upcoming';
import { cn } from '~/lib/utils';

import { transactionQuery } from '@mt/shared';
import type {
  AccountDto,
  RecurringPaymentDto,
  TransactionDto,
  TransactionFilters,
  TransactionPageDto,
} from '@mt/shared';

/** How far either side of the occurrence's day the picker looks to begin with, in days. */
const WINDOW_DAYS = 14;

/** Waits for the typing in the note search to pause before asking again, in milliseconds. */
const SEARCH_DELAY = 250;

interface Props {
  rule: RecurringPaymentDto;
  accounts: AccountDto[];
  /** Names the recurring payment of a transaction that already pays one of its occurrences. */
  recurringPayments: RecurringPaymentDto[];
  /** Makes the transaction the occurrence's payment and closes the picker; throws when it is refused. */
  onMatch: (day: string, transactionId: string) => Promise<void>;
}

/** How many transactions are listed, and whether there are more to load. */
function countText({ items, nextCursor }: TransactionPageDto): string {
  const count = items.length === 1 ? '1 transaction' : `${items.length} transactions`;
  return nextCursor ? `${count}, more to load` : count;
}

/**
 * Picks the existing transaction that pays one occurrence of a recurring payment. It is open while `day` is set. It
 * lists real transactions of the rule's type, newest first, starting on the rule's account and the days around the
 * occurrence; one that already pays an occurrence is shown but cannot be picked.
 */
export function OccurrenceMatchPicker({
  day,
  onClose,
  onCloseAutoFocus,
  ...props
}: Props & { day: string | null; onClose: () => void; onCloseAutoFocus: (event: Event) => void }) {
  const escape = useDialogEscape(onClose);
  // The last day stays on screen while the dialog fades out.
  const [shown, setShown] = useState(day);
  if (day && day !== shown) setShown(day);
  return (
    <Dialog open={day !== null} onOpenChange={(open) => !open && onClose()}>
      {/* It hangs from the top, so it grows downwards as results arrive. */}
      <DialogContent
        className="top-[min(10dvh,6rem)] max-h-[calc(100dvh-min(10dvh,6rem)-1rem)] translate-y-0 grid-cols-[minmax(0,1fr)] content-start sm:max-w-xl"
        onCloseAutoFocus={onCloseAutoFocus}
        {...escape}
      >
        <DialogTitle className="pr-10 font-heading text-lg font-semibold">Match a transaction</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {shown && `Pick the transaction that paid ${props.rule.name} on ${formatDate(shown)}.`}
        </DialogDescription>
        {shown && <Choices key={shown} day={shown} {...props} />}
      </DialogContent>
    </Dialog>
  );
}

function Choices({ day, rule, accounts, recurringPayments, onMatch }: Props & { day: string }) {
  const id = useId();
  const [accountId, setAccountId] = useState(rule.accountId);
  const [from, setFrom] = useState(() => addDays(day, -WINDOW_DAYS));
  const [to, setTo] = useState(() => addDays(day, WINDOW_DAYS));
  const [search, setSearch] = useState('');
  const q = search.trim();
  const filters: TransactionFilters = {
    accountId: accountId || undefined,
    type: rule.type,
    isPlanned: false,
    from: from || undefined,
    to: to || undefined,
    q: q || undefined,
  };
  const query = transactionQuery(filters).toString();
  /** The query on screen now, so an answer that arrives for an earlier one is dropped. */
  const latestQuery = useRef(query);
  latestQuery.current = query;
  /** The rows on screen and the query they answer; while another one loads they stay. */
  const [result, setResult] = useState<(TransactionPageDto & { query: string }) | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [matchError, setMatchError] = useState<string | null>(null);
  /** The row that takes focus once rendered, when "Show more" goes away with the last page. */
  const focusIndex = useRef<number | null>(null);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
  const recurringNames = new Map(recurringPayments.map((payment) => [payment.id, payment.name]));
  const loading = result?.query !== query && !loadError;

  useEffect(() => {
    let stale = false;
    setLoadError(null);
    const timer = setTimeout(
      async () => {
        try {
          const page = await apiGet<TransactionPageDto>(`/api/transactions?${query}`);
          if (!stale) setResult({ ...page, query });
        } catch (e) {
          if (stale) return;
          setResult(null);
          setLoadError(e instanceof Error ? e.message : 'The transactions could not be loaded.');
        }
      },
      q ? SEARCH_DELAY : 0,
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, q]);

  async function showMore(shownCount: number, cursor: string) {
    if (loadingMore) return;
    setLoadingMore(true);
    setLoadError(null);
    try {
      const page = await apiGet<TransactionPageDto>(`/api/transactions?${transactionQuery(filters, { cursor })}`);
      if (latestQuery.current !== query) return;
      if (!page.nextCursor && page.items.length > 0) focusIndex.current = shownCount;
      setResult((current) =>
        current?.query === query
          ? { query, items: [...current.items, ...page.items], nextCursor: page.nextCursor }
          : current,
      );
    } catch (e) {
      if (latestQuery.current === query) {
        setLoadError(e instanceof Error ? e.message : 'The transactions could not be loaded.');
      }
    } finally {
      setLoadingMore(false);
    }
  }

  async function pick(transaction: TransactionDto) {
    if (pending || transaction.recurringId) return;
    setPending(true);
    setMatchError(null);
    try {
      await onMatch(day, transaction.id);
    } catch (e) {
      setMatchError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-3">
      <div className="grid gap-3 min-[24rem]:grid-cols-2">
        <Field className="min-w-0 min-[24rem]:col-span-2">
          <FieldLabel htmlFor={`${id}-account`}>Account</FieldLabel>
          <NativeSelect id={`${id}-account`} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <NativeSelectOption value="">All accounts</NativeSelectOption>
            {accounts.map((account) => (
              <NativeSelectOption key={account.id} value={account.id}>
                {account.name} ({account.currencyCode})
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-from`}>From</FieldLabel>
          <Input id={`${id}-from`} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-to`}>To</FieldLabel>
          <Input id={`${id}-to`} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field className="min-w-0 min-[24rem]:col-span-2">
          <FieldLabel htmlFor={`${id}-search`}>Search notes</FieldLabel>
          <Input
            id={`${id}-search`}
            type="search"
            maxLength={200}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </Field>
      </div>

      <FormError message={matchError} />
      <p role="status" className="text-sm font-medium tabular-nums">
        {loading ? 'Loading transactions…' : result && countText(result)}
      </p>
      {!result ? (
        loading && (
          <div aria-hidden="true" className="grid gap-2">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        )
      ) : result.items.length === 0 ? (
        <p className="text-muted-foreground">No transactions match these filters.</p>
      ) : (
        // The list scrolls inside itself, so the filters stay in view (DESIGN.md, Checklists in a dialog).
        <ul
          aria-label="Transactions to match"
          aria-busy={loading}
          className="grid max-h-[min(24rem,50dvh)] min-w-0 divide-y overflow-y-auto overscroll-contain rounded-lg border"
        >
          {result.items.map((transaction, index) => {
            const paid = transaction.recurringId
              ? `Pays ${recurringNames.get(transaction.recurringId) ?? 'a recurring payment'}, ${formatDate(transaction.occurrenceDate!)}`
              : null;
            const account = accountNames.get(transaction.accountId);
            return (
              <li key={transaction.id} className="min-w-0">
                {/* `aria-disabled`, not `disabled`, so a keyboard reaches the row and hears why it cannot be picked. */}
                <Button
                  variant="ghost"
                  aria-disabled={paid !== null || pending}
                  ref={(button) => {
                    if (!button || focusIndex.current !== index) return;
                    focusIndex.current = null;
                    button.focus();
                  }}
                  onClick={() => void pick(transaction)}
                  className={cn(
                    'grid h-auto w-full grid-cols-[minmax(0,1fr)_7.5rem] items-start justify-normal gap-x-3 gap-y-0.5 px-3 py-2.5 text-left font-normal whitespace-normal aria-disabled:cursor-default aria-disabled:hover:bg-transparent',
                    paid && 'text-muted-foreground',
                  )}
                >
                  <span className="font-medium wrap-anywhere" title={transaction.note ?? undefined}>
                    {transaction.transferId && <span className="text-muted-foreground">Transfer </span>}
                    {transaction.note ? shortenNote(transaction.note) : 'No note'}
                  </span>
                  <span className="row-span-2 text-right">
                    <Money
                      amount={transaction.amount}
                      currency={transaction.currencyCode}
                      flow={transaction.type === 'expense' ? 'out' : 'in'}
                      fit="7.5rem"
                      wrap
                      className="font-medium"
                    />
                  </span>
                  <span className="text-caption text-muted-foreground wrap-anywhere">
                    <time dateTime={transaction.time} className="whitespace-nowrap">
                      {formatDate(transaction.time)}
                    </time>{' '}
                    · {account}
                  </span>
                  {paid && <span className="col-span-2 text-caption text-foreground wrap-anywhere">{paid}</span>}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <FormError message={loadError} />
      {result?.nextCursor && !loading && (
        // `aria-disabled`, not `disabled`, so the button keeps focus while the next page loads.
        <Button
          variant="outline"
          className="justify-self-start"
          aria-disabled={loadingMore}
          onClick={() => void showMore(result.items.length, result.nextCursor!)}
        >
          Show more
        </Button>
      )}
    </div>
  );
}
