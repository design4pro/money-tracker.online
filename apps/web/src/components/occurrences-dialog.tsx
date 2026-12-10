import { CircleCheck, ReceiptText, SkipForward, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FormError } from '~/components/form-error';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { OccurrenceMatchPicker } from '~/components/occurrence-match-picker';
import { amountToRecord, asksForAmount, RecordAmountDialog } from '~/components/record-amount-dialog';
import { RowActions } from '~/components/row-actions';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '~/components/ui/dialog';
import { Skeleton } from '~/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { useDialogEscape } from '~/hooks/use-dialog-escape';
import { useLocalToday } from '~/hooks/use-local-today';
import { useReturnFocus } from '~/hooks/use-return-focus';
import { apiGet, apiSend } from '~/lib/api-client';
import { formatDate } from '~/lib/format';
import { scheduleText } from '~/lib/recurrence-text';

import type {
  AccountDto,
  OccurrenceActionDto,
  OccurrenceDto,
  OccurrencePageDto,
  RecurringPaymentDto,
} from '@mt/shared';

/**
 * A recurring payment's occurrences, newest first, with the actions of each. It is open while `rule` is set;
 * `onChanged` runs after an action changed the rule or its payments.
 */
export function OccurrencesDialog({
  rule,
  accounts,
  recurringPayments,
  onClose,
  onChanged,
}: {
  rule: RecurringPaymentDto | null;
  accounts: AccountDto[];
  /** Names the recurring payments in the match picker. */
  recurringPayments: RecurringPaymentDto[];
  onClose: () => void;
  onChanged: () => void | Promise<void>;
}) {
  const onCloseAutoFocus = useReturnFocus(rule !== null);
  const escape = useDialogEscape(onClose);
  // The last rule stays on screen while the dialog fades out.
  const [shown, setShown] = useState(rule);
  if (rule && rule !== shown) setShown(rule);
  return (
    <Dialog open={rule !== null} onOpenChange={(open) => !open && onClose()}>
      {/* It hangs from the top, so it grows downwards as pages arrive. */}
      <DialogContent
        className="top-[min(10dvh,6rem)] max-h-[calc(100dvh-min(10dvh,6rem)-1rem)] translate-y-0 grid-cols-[minmax(0,1fr)] sm:max-w-3xl"
        onCloseAutoFocus={onCloseAutoFocus}
        {...escape}
      >
        <DialogTitle className="pr-10 font-heading text-lg font-semibold wrap-anywhere">
          Occurrences of {shown?.name}
        </DialogTitle>
        <DialogDescription>
          {shown && (
            <>
              {scheduleText(shown)} ·{' '}
              <Money
                amount={shown.amount}
                currency={shown.currencyCode}
                flow={shown.type === 'income' ? 'in' : 'out'}
              />
              {shown.variableAmount && ' (estimated)'}
            </>
          )}
        </DialogDescription>
        {shown && (
          <OccurrenceList
            key={shown.id}
            rule={shown}
            accounts={accounts}
            recurringPayments={recurringPayments}
            onChanged={onChanged}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The next occurrence is due from its day's start in the reader's own time zone, and overdue once the day has passed.
 * A paused rule's is never overdue, as in the rules table.
 */
function statusOf({ status, day }: OccurrenceDto, today: string | null, paused: boolean) {
  if (status === 'paid') return { label: 'Paid', variant: 'success' } as const;
  if (status === 'not_paid') return { label: 'Not paid', variant: 'outline' } as const;
  return !paused && today !== null && day < today
    ? ({ label: 'Overdue', variant: 'danger' } as const)
    : ({ label: 'Due', variant: 'info' } as const);
}

/** The API's default and largest page of occurrences. */
const PAGE_SIZE = 24;
const MAX_PAGE_SIZE = 100;

/**
 * List pattern (DESIGN.md, Tables): below a 34rem table each row is a two-line grid, the day, status and actions above
 * the payment and its amount. The actions column is as wide as its one button, so the badges end together.
 */
const LIST_ROW =
  '@max-[34rem]:grid @max-[34rem]:grid-cols-[minmax(0,1fr)_auto_2rem] @max-[34rem]:pointer-coarse:grid-cols-[minmax(0,1fr)_auto_2.75rem] @max-[34rem]:items-center @max-[34rem]:gap-x-2 @max-[34rem]:gap-y-1 @max-[34rem]:px-3 @max-[34rem]:py-2';
const LIST_CELL = '@max-[34rem]:p-0';

function OccurrenceList({
  rule,
  accounts,
  recurringPayments,
  onChanged,
}: {
  rule: RecurringPaymentDto;
  accounts: AccountDto[];
  recurringPayments: RecurringPaymentDto[];
  onChanged: () => void | Promise<void>;
}) {
  const today = useLocalToday();
  const [page, setPage] = useState<OccurrencePageDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  /** The day of the row that takes focus once rendered, when the control the user was on goes away. */
  const focusDay = useRef<string | null>(null);
  /** The day the match picker is open for. */
  const [matching, setMatching] = useState<string | null>(null);
  /** The day whose amount is being entered, for a rule that asks for it. */
  const [entering, setEntering] = useState<string | null>(null);
  /** The day a dialog over the list just paid, whose row takes focus as that dialog closes. */
  const paidInDialog = useRef<string | null>(null);
  const rows = useRef<HTMLTableSectionElement>(null);
  const returnFocus = useReturnFocus(matching !== null);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
  const currency = accounts.find((account) => account.id === rule.accountId)?.currencyCode ?? rule.currencyCode;

  /**
   * The number of the last load started. Only that load's answer is shown: an earlier one may have been read before
   * a change the later one already shows. Development runs the mount effect twice, which starts two loads at once.
   */
  const lastLoad = useRef(0);
  const load = useCallback(
    async (before: string | null, limit?: number) => {
      const loadNumber = ++lastLoad.current;
      const isLast = () => loadNumber === lastLoad.current;
      setPending(true);
      setError(null);
      try {
        const query = before ? `?before=${before}` : limit ? `?limit=${limit}` : '';
        const next = await apiGet<OccurrencePageDto>(`/api/recurring/${rule.id}/occurrences${query}`);
        if (!isLast()) return;
        if (before && !next.nextBefore) focusDay.current = next.items[0]?.day ?? null;
        setPage((current) =>
          before && current ? { items: [...current.items, ...next.items], nextBefore: next.nextBefore } : next,
        );
      } catch (e) {
        if (isLast()) setError(e instanceof Error ? e.message : 'The occurrences could not be loaded.');
      } finally {
        if (isLast()) setPending(false);
      }
    },
    [rule.id],
  );

  useEffect(() => {
    void load(null);
  }, [load]);

  /** Runs one row's action; the row takes focus afterwards, as the control that was used may be gone. */
  async function act(day: string, call: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    setActionError(null);
    try {
      await call();
      focusDay.current = day;
      await onChanged();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  /** Shows what an action's answer says about its occurrence and the next one. */
  function show({ occurrence, recurringPayment }: OccurrenceActionDto) {
    setPage((current) => {
      if (!current) return current;
      const items = current.items.map((item) => (item.day === occurrence.day ? occurrence : item));
      const { nextDate } = recurringPayment;
      // Recording or matching the next occurrence moves the rule on, so the one after joins the top of the list.
      if (nextDate && items[0] && nextDate > items[0].day) {
        // The answer has no `expected` for this row; the record dialog asks for it when it needs it.
        items.unshift({ day: nextDate, status: 'next', payment: null, expected: null });
      }
      return { ...current, items };
    });
  }

  /** Records or unmatches one occurrence. */
  const change = (day: string, action: 'record' | 'unmatch') =>
    act(day, async () => {
      show(await apiSend<OccurrenceActionDto>('POST', `/api/recurring/${rule.id}/occurrences/${day}/${action}`));
    });

  /** Shows the answer of an action taken in a dialog over the list; the caller then closes that dialog. */
  function showPaid(day: string, answer: OccurrenceActionDto) {
    show(answer);
    setActionError(null);
    paidInDialog.current = day;
  }

  /** Reloads the page behind. A dialog is closing, so what goes wrong is shown in the list. */
  async function reload() {
    try {
      await onChanged();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    }
  }

  function focusPaidRow(event: Event) {
    if (!paidInDialog.current) return;
    event.preventDefault();
    rows.current?.querySelector<HTMLElement>(`[data-day="${paidInDialog.current}"]`)?.focus();
  }

  /** Makes a transaction the payment of one occurrence; a refusal is thrown to the picker. */
  async function match(day: string, transactionId: string) {
    const path = `/api/recurring/${rule.id}/occurrences/${day}/match`;
    showPaid(day, await apiSend<OccurrenceActionDto>('POST', path, { transactionId }));
    setMatching(null);
    await reload();
  }

  /** Records one occurrence at the entered amount; a refusal is thrown to the dialog. */
  async function recordEntered(day: string, amount: string) {
    const path = `/api/recurring/${rule.id}/occurrences/${day}/record`;
    showPaid(day, await apiSend<OccurrenceActionDto>('POST', path, { amount }));
    setEntering(null);
    void reload();
  }

  /** Skips the next occurrence and reloads the rows on screen, plus the one that is next now. */
  const skip = (day: string, shownCount: number) =>
    act(day, async () => {
      await apiSend('POST', `/api/recurring/${rule.id}/skip`);
      await load(null, Math.min(Math.max(shownCount + 1, PAGE_SIZE), MAX_PAGE_SIZE));
    });

  if (!page) {
    return error ? (
      <div className="grid justify-items-start gap-3">
        <FormError message={error} />
        <Button variant="outline" onClick={() => void load(null)}>
          Try again
        </Button>
      </div>
    ) : (
      <div role="status" aria-busy="true" className="grid gap-2">
        <span className="sr-only">Loading occurrences…</span>
        <Skeleton className="h-9" />
        <Skeleton className="h-9" />
        <Skeleton className="h-9" />
      </div>
    );
  }
  if (page.items.length === 0) return <p className="text-muted-foreground">No occurrences yet.</p>;

  const { items, nextBefore } = page;
  return (
    <div className="@container grid min-w-0 justify-items-start gap-3">
      <FormError message={actionError} />
      <Table aria-label={`Occurrences of ${rule.name}`} className="table-fixed @max-[34rem]:block">
        <TableHeader className="@max-[34rem]:sr-only">
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col" className="w-30">
              Day
            </TableHead>
            <TableHead scope="col" className="w-28">
              Status
            </TableHead>
            <TableHead scope="col">Payment</TableHead>
            <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
              Amount
            </TableHead>
            <TableHead scope="col" className="w-15">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody ref={rows} className="@max-[34rem]:block">
          {items.map((occurrence) => {
            const { day, payment } = occurrence;
            const status = statusOf(occurrence, today, rule.status === 'paused');
            const account = payment && accountNames.get(payment.accountId);
            return (
              <TableRow
                key={day}
                data-day={day}
                tabIndex={-1}
                ref={(row) => {
                  if (!row || focusDay.current !== day) return;
                  focusDay.current = null;
                  row.focus();
                }}
                className={LIST_ROW}
              >
                <TableCell className={`tabular-nums @max-[34rem]:col-start-1 @max-[34rem]:row-start-1 ${LIST_CELL}`}>
                  <time dateTime={day}>{formatDate(day)}</time>
                </TableCell>
                <TableCell
                  className={`@max-[34rem]:col-start-2 @max-[34rem]:row-start-1 @max-[34rem]:justify-self-end ${LIST_CELL}`}
                >
                  <Badge variant={status.variant}>{status.label}</Badge>
                </TableCell>
                {/* An unpaid row has nothing for its second line, so the list leaves the empty cells out. */}
                <TableCell
                  className={`min-w-0 @max-[34rem]:col-start-1 @max-[34rem]:row-start-2 ${LIST_CELL} ${payment ? '' : '@max-[34rem]:hidden'}`}
                >
                  {payment && (
                    <>
                      <time dateTime={payment.time} className="block tabular-nums">
                        {formatDate(payment.time)}
                      </time>
                      <span className="block truncate text-caption text-muted-foreground" title={account ?? undefined}>
                        {account}
                      </span>
                    </>
                  )}
                </TableCell>
                <TableCell
                  className={`text-right @max-[34rem]:col-span-2 @max-[34rem]:col-start-2 @max-[34rem]:row-start-2 @max-[34rem]:w-30 @max-[34rem]:justify-self-end @max-[34rem]:[--amount-box:7.5rem] ${LIST_CELL} ${payment ? '' : '@max-[34rem]:hidden'}`}
                >
                  {payment && (
                    <Money
                      amount={payment.amount}
                      currency={payment.currencyCode}
                      flow={rule.type === 'income' ? 'in' : 'out'}
                      fit={`var(--amount-box, ${AMOUNT_BOX})`}
                      wrap
                      className="@min-[34rem]:whitespace-nowrap"
                    />
                  )}
                </TableCell>
                <TableCell
                  className={`py-1 @max-[34rem]:col-start-3 @max-[34rem]:row-start-1 @max-[34rem]:justify-self-end ${LIST_CELL}`}
                >
                  <RowActions
                    name={`occurrence ${formatDate(day)}`}
                    primary={
                      payment
                        ? { label: 'Unmatch', icon: Undo2, onSelect: () => void change(day, 'unmatch') }
                        : {
                            label: 'Record',
                            icon: CircleCheck,
                            onSelect: () => {
                              if (!asksForAmount(rule, currency)) {
                                void change(day, 'record');
                                return;
                              }
                              paidInDialog.current = null;
                              setEntering(day);
                            },
                          }
                    }
                    items={
                      payment
                        ? []
                        : [
                            {
                              label: 'Match',
                              icon: ReceiptText,
                              onSelect: () => {
                                paidInDialog.current = null;
                                setMatching(day);
                              },
                            },
                            ...(occurrence.status === 'next'
                              ? [{ label: 'Skip', icon: SkipForward, onSelect: () => void skip(day, items.length) }]
                              : []),
                          ]
                    }
                    collapse
                  />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <FormError message={error} />
      {nextBefore && (
        // `aria-disabled`, not `disabled`, so the button keeps focus while the next page loads.
        <Button variant="outline" aria-disabled={pending} onClick={() => !pending && void load(nextBefore)}>
          Show more
        </Button>
      )}
      <OccurrenceMatchPicker
        day={matching}
        rule={rule}
        accounts={accounts}
        recurringPayments={recurringPayments}
        onMatch={match}
        onClose={() => setMatching(null)}
        onCloseAutoFocus={(event) => {
          if (!paidInDialog.current) return returnFocus(event);
          focusPaidRow(event);
        }}
      />
      <RecordAmountDialog
        target={entering ? amountToRecord(rule, currency, entering) : null}
        onRecord={(amount) => recordEntered(entering!, amount)}
        onClose={() => setEntering(null)}
        onCloseAutoFocus={focusPaidRow}
      />
    </div>
  );
}
