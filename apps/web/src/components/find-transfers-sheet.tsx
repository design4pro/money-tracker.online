import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { FormError } from '~/components/form-error';
import { SuggestionActions, useNotATransfer } from '~/components/not-a-transfer';
import { TransferSide, transferSideName } from '~/components/transfer-side';
import { Button } from '~/components/ui/button';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '~/components/ui/sheet';
import { Skeleton } from '~/components/ui/skeleton';
import { useDialogEscape } from '~/hooks/use-dialog-escape';
import { useIsMobile } from '~/hooks/use-mobile';
import { useReturnFocus } from '~/hooks/use-return-focus';
import { apiGet, apiSend } from '~/lib/api-client';
import {
  defaultScanRange,
  pairKey,
  withMoreMatches,
  withoutDismissed,
  withoutLinked,
} from '~/lib/transfer-suggestions';
import { noteLabel } from '~/lib/transfers';
import { cn } from '~/lib/utils';

import type { AccountDto, TransactionDto, TransferSuggestionsDto } from '@mt/shared';

/** How many expenses one request brings. */
const PAGE_SIZE = 20;

interface Props {
  accounts: AccountDto[];
  /** Called after each pair is linked, so the page behind can reload. */
  onLinked: () => void | Promise<void>;
}

/**
 * Lists the expense and income pairs of a range of days that look like transfers. Each can be linked, or marked as not
 * a transfer.
 */
export function FindTransfersSheet({
  open,
  onClose,
  returnFocus,
  ...props
}: Props & {
  open: boolean;
  onClose: () => void;
  /** Where focus goes on close when the button it was opened from is gone. */
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const mobile = useIsMobile();
  const onCloseAutoFocus = useReturnFocus(open, returnFocus);
  const escape = useDialogEscape(onClose);
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side={mobile ? 'bottom' : 'right'}
        className={cn('gap-0 overflow-y-auto', mobile ? 'max-h-[92dvh] rounded-t-xl' : 'sm:max-w-lg')}
        onCloseAutoFocus={onCloseAutoFocus}
        {...escape}
      >
        <SheetHeader className="pr-12">
          <SheetTitle className="font-heading text-lg">Find transfers</SheetTitle>
          <SheetDescription>
            Expenses and incomes that look like two sides of one transfer. Link a pair, or say it is not a transfer.
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Scan {...props} />
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** The date range and the suggestions in it. It is mounted while the sheet is open, so each opening starts over. */
function Scan(props: Props) {
  const id = useId();
  // `run` counts the submits, so asking for the same range again loads it again.
  const [scan, setScan] = useState(() => ({ ...defaultScanRange(), run: 0 }));
  // A scan asked for while a pair is being linked or dismissed could still list that pair, so the submit is dropped.
  const savingRef = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current) return;
    const data = new FormData(event.currentTarget);
    setScan(({ run }) => ({ from: String(data.get('from')), to: String(data.get('to')), run: run + 1 }));
  }

  return (
    <>
      <form aria-label="Date range" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        {(['from', 'to'] as const).map((name) => (
          <Field key={name}>
            <FieldLabel htmlFor={`${id}-${name}`}>{name === 'from' ? 'From date' : 'To date'}</FieldLabel>
            <Input id={`${id}-${name}`} name={name} type="date" required defaultValue={scan[name]} />
          </Field>
        ))}
        <Button type="submit" variant="outline" className="sm:col-span-full sm:justify-self-end">
          Show suggestions
        </Button>
      </form>
      <Results key={scan.run} from={scan.from} to={scan.to} savingRef={savingRef} {...props} />
    </>
  );
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

function fetchSuggestions(from: string, to: string, offset: number, limit = PAGE_SIZE) {
  const query = new URLSearchParams({ from, to, limit: String(limit), offset: String(offset) });
  return apiGet<TransferSuggestionsDto>(`/api/transfers/suggestions?${query}`);
}

function Results({
  from,
  to,
  savingRef,
  accounts,
  onLinked,
}: Props & { from: string; to: string; savingRef: RefObject<boolean> }) {
  /** The expenses loaded so far, the dismissed pairs among them included, so that Undo can show one again. */
  const [found, setFound] = useState<TransferSuggestionsDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ expenseId: string; message: string } | null>(null);
  // One request that changes the list runs at a time, so a page is never asked for at an offset that is moving, nor
  // counted while a dismissal is being undone.
  const [pending, setPending] = useState(false);
  const running = useRef<Promise<void> | null>(null);
  const { dismissed, dismiss, announce, notice, toaster } = useNotATransfer(async (undo) => {
    // The toast closes when Undo is pressed, so a busy list makes it wait rather than dropping it like a button.
    while (running.current) await running.current;
    await alone(undo);
  });
  const shown = found && withoutDismissed(found, dismissed);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
  const accountName = (accountId: string) => accountNames.get(accountId) ?? accountId;

  useEffect(() => {
    let stale = false;
    fetchSuggestions(from, to, 0).then(
      (page) => !stale && setFound(page),
      (e: unknown) => !stale && setLoadError(message(e)),
    );
    return () => {
      stale = true;
    };
  }, [from, to]);

  // Linking and dismissing can take every loaded expense away while the range holds more, so the next page comes by itself. After a
  // failed request it waits for "Load more".
  const emptied = shown !== null && shown.items.length === 0 && shown.total > 0;
  const loadNextPage = useEffectEvent(() => void loadMore());
  useEffect(() => {
    if (emptied && !pending && !loadError) loadNextPage();
  }, [emptied, pending, loadError]);

  /** Runs a request that changes the list, holding the others off until it is done. It must not reject. */
  function alone(request: () => Promise<void>): Promise<void> {
    setPending(true);
    running.current = request().finally(() => {
      running.current = null;
      setPending(false);
    });
    return running.current;
  }

  async function loadMore() {
    if (!found || !shown || running.current) return;
    await alone(async () => {
      setLoadError(null);
      try {
        // The API leaves dismissed pairs out, so it counts and pages without the expenses hidden here.
        const page = await fetchSuggestions(from, to, shown.items.length);
        const listed = new Set(found.items.map((item) => item.expense.id));
        setFound({
          total: page.total + (found.items.length - shown.items.length),
          items: [...found.items, ...page.items.filter((item) => !listed.has(item.expense.id))],
        });
      } catch (e) {
        setLoadError(message(e));
      }
    });
  }

  /** Runs one request about a pair, showing its failure under the expense. */
  async function save(expenseId: string, request: () => Promise<void>) {
    if (running.current) return;
    await alone(async () => {
      setRowError(null);
      savingRef.current = true;
      try {
        await request();
      } catch (e) {
        setRowError({ expenseId, message: message(e) });
      } finally {
        savingRef.current = false;
      }
    });
  }

  /**
   * Dismisses a pair. When that hides its expense, the API is asked what is in the expense's place now: if it is still
   * the expense, it has matches that were not listed before, and they are shown. Otherwise the next page would start
   * one expense early and the total would count it twice.
   */
  async function dismissPair(expenseId: string, incomeId: string) {
    await dismiss(expenseId, incomeId);
    if (!found || !shown) return;
    const left = withoutDismissed(found, new Set(dismissed).add(pairKey(expenseId, incomeId)));
    if (left.items.some((item) => item.expense.id === expenseId)) return;
    const place = shown.items.findIndex((item) => item.expense.id === expenseId);
    try {
      const [there] = (await fetchSuggestions(from, to, place, 1)).items;
      if (there) setFound((current) => current && withMoreMatches(current, there));
    } catch (e) {
      setLoadError(message(e));
    }
  }

  const link = (expense: TransactionDto, income: TransactionDto) =>
    save(expense.id, async () => {
      await apiSend('POST', '/api/transfers/link', { expenseId: expense.id, incomeId: income.id });
      savingRef.current = false;
      setFound((current) => current && withoutLinked(current, expense.id, income.id));
      announce('Linked as a transfer.');
      await onLinked();
    });

  if (!shown) {
    if (loadError) return <FormError message={loadError} />;
    return (
      <div role="status" className="grid gap-2">
        <span className="sr-only">Looking for transfer suggestions…</span>
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    );
  }

  const hasMore = shown.items.length < shown.total;
  return (
    <div className="grid min-w-0 gap-3">
      {notice}
      {shown.items.length === 0 && !hasMore ? (
        <p className="text-muted-foreground">
          No transfer suggestions in this range: no expense has an income on another account that is close in amount and
          date.
        </p>
      ) : (
        <ul aria-label="Suggested transfers" className="grid min-w-0 gap-3">
          {shown.items.map(({ expense, matches }) => (
            <li key={expense.id} className="grid min-w-0 gap-2 rounded-lg px-3 py-2.5 ring-1 ring-foreground/10">
              <TransferSide transaction={expense} account={accountName(expense.accountId)} />
              {rowError?.expenseId === expense.id && <FormError message={rowError.message} />}
              <ul aria-label={`Suggestions for ${noteLabel(expense)}`} className="grid min-w-0 divide-y border-t pl-3">
                {matches.map(({ transaction, confidence }) => (
                  <li
                    key={transaction.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2 last:pb-0"
                  >
                    <div className="grid min-w-0 gap-0.5">
                      <TransferSide transaction={transaction} account={accountName(transaction.accountId)} />
                      <span className="text-caption text-muted-foreground">Confidence {confidence}%</span>
                    </div>
                    <SuggestionActions
                      linkLabel={`Link ${transferSideName(transaction, accountName(transaction.accountId))} with ${transferSideName(expense, accountName(expense.accountId))}`}
                      dismissLabel={`Not a transfer: ${transferSideName(transaction, accountName(transaction.accountId))} with ${transferSideName(expense, accountName(expense.accountId))}`}
                      pending={pending}
                      onLink={() => void link(expense, transaction)}
                      onDismiss={() => void save(expense.id, () => dismissPair(expense.id, transaction.id))}
                    />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <FormError message={loadError} />
      {hasMore && (
        <Button
          variant="outline"
          className="justify-self-center aria-disabled:cursor-default aria-disabled:opacity-50"
          aria-disabled={pending}
          onClick={() => void loadMore()}
        >
          Load more
        </Button>
      )}
      {toaster}
    </div>
  );
}
