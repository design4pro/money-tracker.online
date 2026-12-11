import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { FormError } from '~/components/form-error';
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
import { defaultScanRange, withoutLinked } from '~/lib/transfer-suggestions';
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

/** Lists the expense and income pairs of a range of days that look like transfers, and links the ones picked. */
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
            Expenses and incomes that look like two sides of one transfer. Nothing changes until you link a pair.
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
  // A scan asked for while a pair is being linked could still list that pair, so the submit is dropped.
  const linkingRef = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (linkingRef.current) return;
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
      <Results key={scan.run} from={scan.from} to={scan.to} linkingRef={linkingRef} {...props} />
    </>
  );
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

function fetchSuggestions(from: string, to: string, offset: number) {
  const query = new URLSearchParams({ from, to, limit: String(PAGE_SIZE), offset: String(offset) });
  return apiGet<TransferSuggestionsDto>(`/api/transfers/suggestions?${query}`);
}

function Results({
  from,
  to,
  linkingRef,
  accounts,
  onLinked,
}: Props & { from: string; to: string; linkingRef: RefObject<boolean> }) {
  const [found, setFound] = useState<TransferSuggestionsDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<{ expenseId: string; message: string } | null>(null);
  // One request that changes the list runs at a time, so a page is never asked for at an offset that is moving.
  const [pending, setPending] = useState(false);
  const [linkedCount, setLinkedCount] = useState(0);
  const linkedStatus = useRef<HTMLParagraphElement>(null);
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

  // The button that was pressed leaves with its pair, so focus moves to the confirmation.
  useEffect(() => {
    if (linkedCount > 0) linkedStatus.current?.focus();
  }, [linkedCount]);

  // Linking can take every loaded expense away while the range holds more, so the next page comes by itself. After a
  // failed request it waits for "Load more".
  const emptied = found !== null && found.items.length === 0 && found.total > 0;
  const loadNextPage = useEffectEvent(() => void loadMore());
  useEffect(() => {
    if (emptied && !pending && !loadError) loadNextPage();
  }, [emptied, pending, loadError]);

  async function loadMore() {
    if (!found || pending) return;
    setPending(true);
    setLoadError(null);
    try {
      const page = await fetchSuggestions(from, to, found.items.length);
      const listed = new Set(found.items.map((item) => item.expense.id));
      setFound({
        total: page.total,
        items: [...found.items, ...page.items.filter((item) => !listed.has(item.expense.id))],
      });
    } catch (e) {
      setLoadError(message(e));
    } finally {
      setPending(false);
    }
  }

  async function link(expense: TransactionDto, income: TransactionDto) {
    if (pending) return;
    setPending(true);
    setLinkError(null);
    linkingRef.current = true;
    try {
      await apiSend('POST', '/api/transfers/link', { expenseId: expense.id, incomeId: income.id });
      linkingRef.current = false;
      setFound((current) => current && withoutLinked(current, expense.id, income.id));
      setLinkedCount((count) => count + 1);
      await onLinked();
    } catch (e) {
      setLinkError({ expenseId: expense.id, message: message(e) });
    } finally {
      linkingRef.current = false;
      setPending(false);
    }
  }

  if (!found) {
    if (loadError) return <FormError message={loadError} />;
    return (
      <div role="status" className="grid gap-2">
        <span className="sr-only">Looking for transfer suggestions…</span>
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    );
  }

  const hasMore = found.items.length < found.total;
  return (
    <div className="grid min-w-0 gap-3">
      <p ref={linkedStatus} role="status" tabIndex={-1} className="text-sm text-muted-foreground empty:sr-only">
        {linkedCount > 0 && 'Linked as a transfer.'}
      </p>
      {found.items.length === 0 && !hasMore ? (
        <p className="text-muted-foreground">
          No transfer suggestions in this range: no expense has an income on another account that is close in amount and
          date.
        </p>
      ) : (
        <ul aria-label="Suggested transfers" className="grid min-w-0 gap-3">
          {found.items.map(({ expense, matches }) => (
            <li key={expense.id} className="grid min-w-0 gap-2 rounded-lg px-3 py-2.5 ring-1 ring-foreground/10">
              <TransferSide transaction={expense} account={accountName(expense.accountId)} />
              {linkError?.expenseId === expense.id && <FormError message={linkError.message} />}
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
                    {/* `aria-disabled`, not `disabled`, so the button keeps focus while the pair is linked. */}
                    <Button
                      variant="outline"
                      className="aria-disabled:cursor-default aria-disabled:opacity-50"
                      aria-label={`Link ${transferSideName(transaction, accountName(transaction.accountId))} with ${transferSideName(expense, accountName(expense.accountId))}`}
                      aria-disabled={pending}
                      onClick={() => void link(expense, transaction)}
                    >
                      Link
                    </Button>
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
    </div>
  );
}
