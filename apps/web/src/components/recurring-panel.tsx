import { CircleCheck, ListChecks, Pause, Pencil, Play, SkipForward, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { CurrencyOption } from '~/components/account-form';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { OccurrencesDialog } from '~/components/occurrences-dialog';
import {
  amountToRecord,
  asksForAmount,
  RecordAmountDialog,
  type AmountToRecord,
} from '~/components/record-amount-dialog';
import {
  KIND_LABELS,
  RecurringForm,
  type RecurringCreateBody,
  type RecurringPatchBody,
} from '~/components/recurring-form';
import { RecurringSuggestions } from '~/components/recurring-suggestions';
import { ConfirmDialog, RowActions, type RowAction } from '~/components/row-actions';
import { Badge } from '~/components/ui/badge';
import { Label } from '~/components/ui/label';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group';
import { useLocalToday } from '~/hooks/use-local-today';
import { ApiError, apiSend } from '~/lib/api-client';
import { formatDate } from '~/lib/format';
import { scheduleText } from '~/lib/recurrence-text';
import { addDays, isOverdue, overdueBefore, upcomingOccurrences } from '~/lib/upcoming';

import type { AccountDto, CategoryDto, RecurringCandidateDto, RecurringKind, RecurringPaymentDto } from '@mt/shared';

interface Props {
  rules: RecurringPaymentDto[];
  accounts: AccountDto[];
  categories: CategoryDto[];
  /** The currencies the form offers. */
  currencies?: CurrencyOption[];
  onChanged: () => void | Promise<void>;
  /**
   * The day the rules were loaded on, as `YYYY-MM-DD`. The upcoming list counts its days from it while the user's
   * local date is still unknown (in the server render and while the page hydrates), so both render the same rows;
   * without it the list waits for the local date.
   */
  loadedOn?: string;
}

const HORIZONS = [30, 90, 365] as const;

type KindFilter = 'all' | RecurringKind;

const FILTER_LABELS: Record<KindFilter, string> = {
  all: 'All',
  subscription: 'Subscriptions',
  bill: 'Bills',
  installment: 'Installments',
};

/** What deleting a rule does to the transactions that pay it. */
function keptText(count: number): string {
  return count === 1
    ? 'Its 1 recorded or matched transaction is kept.'
    : `Its ${count} recorded or matched transactions are kept.`;
}

// A row's second line: the badge keeps its whole width and the caption truncates first. With less than 6rem left
// beside the badge, the caption goes to a line of its own.
const DETAILS_LINE = 'flex flex-wrap items-center gap-x-1.5 gap-y-0.5';
const DETAILS_CAPTION = 'min-w-24 flex-1 basis-0 truncate text-caption text-muted-foreground';

function KindBadge({ kind }: { kind: RecurringKind }) {
  return (
    <Badge variant="outline" className="py-0">
      {KIND_LABELS[kind]}
    </Badge>
  );
}

/** How far an installment is: the payments made of those planned, and whether any is still to come. */
function InstallmentProgress({ rule }: { rule: RecurringPaymentDto }) {
  if (rule.kind !== 'installment' || rule.occurrenceTotal === null) return null;
  return (
    <span className="shrink-0 text-caption tabular-nums">
      {rule.paymentCount} of {rule.occurrenceTotal} paid
      {rule.nextDate === null && (
        <>
          {' · '}
          <span className="font-medium">Finished</span>
        </>
      )}
    </span>
  );
}

/** Adds, edits, records, skips, pauses and deletes recurring payments, and lists their occurrences. */
export function RecurringPanel({ rules, accounts, categories, currencies, onChanged, loadedOn }: Props) {
  const id = useId();
  const today = useLocalToday();
  const [editing, setEditing] = useState<RecurringPaymentDto | null>(null);
  /** The suggestion the form for a new rule is filled from. */
  const [suggested, setSuggested] = useState<RecurringCandidateDto | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [listingId, setListingId] = useState<string | null>(null);
  // The occurrence whose amount is being entered, as it was when Record was chosen, so a reload does not change the
  // dialog.
  const [recording, setRecording] = useState<AmountToRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [horizon, setHorizon] = useState<(typeof HORIZONS)[number]>(30);
  const [kind, setKind] = useState<KindFilter>('all');
  // The rules both tables list. The dialogs look rules up among all of them.
  const shownRules = kind === 'all' ? rules : rules.filter((rule) => rule.kind === kind);
  const accountNames = new Map(accounts.map((a) => [a.id, a]));
  const confirmingRule = rules.find((rule) => rule.id === confirming);
  // Overdue labels follow the user's local date, so the rules table and the upcoming list agree with the form's
  // default first date. While that date is unknown, a date before the day before `loadedOn` is labelled, as it is
  // overdue in every time zone; the day before `loadedOn` and later get their label after hydration. A narrow upcoming
  // list stacks the label under the date and grows, so the server render already labels most overdue rows.
  const overdueFrom = overdueBefore(today, loadedOn);
  const upcomingFrom = today ?? loadedOn;

  async function run(call: () => Promise<unknown>, after?: () => void) {
    setError(null);
    setPending(true);
    try {
      await call();
      after?.();
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  /**
   * Records the occurrence the dialog names at the entered amount. It is asked for by its day, so the amount cannot
   * land on a later one if the rule has moved on since the dialog opened.
   */
  async function recordEntered({ ruleId, day }: { ruleId: string; day: string }, amount: string) {
    try {
      await apiSend('POST', `/api/recurring/${ruleId}/occurrences/${day}/record`, { amount });
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409) throw e;
      void reload();
      return 'This payment was already recorded, so nothing was added.';
    }
    setRecording(null);
    void reload();
  }

  /** Reloads the page behind a dialog; what goes wrong is not the dialog's to show. */
  async function reload() {
    try {
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    }
  }

  function handleSubmit(body: RecurringCreateBody | RecurringPatchBody, reset: () => void) {
    void run(
      () =>
        editing
          ? apiSend('PATCH', `/api/recurring/${editing.id}`, body)
          : apiSend('POST', '/api/recurring', { ...body, candidateSignature: suggested?.signature }),
      () => {
        setEditing(null);
        setSuggested(null);
        reset();
      },
    );
  }

  return (
    <>
      {accounts.length === 0 ? (
        <p className="mb-6 text-muted-foreground">Add an account first to schedule payments.</p>
      ) : (
        <RecurringForm
          // The form reads its initial values when it mounts.
          key={suggested?.signature ?? 'blank'}
          rule={editing}
          initialValues={suggested ? { ...suggested, kind: 'subscription' } : undefined}
          accounts={accounts}
          categories={categories}
          currencies={currencies}
          pending={pending}
          error={error}
          onSubmit={handleSubmit}
          onCancel={() => {
            setEditing(null);
            setSuggested(null);
            setError(null);
          }}
        />
      )}

      {rules.length > 0 && (
        // Above both tables, as it narrows both. All four fit a 320px screen with the tighter padding.
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Show recurring payments"
          className="mb-4"
          value={kind}
          // Pressing the chosen one again would leave nothing chosen.
          onValueChange={(value) => value && setKind(value as KindFilter)}
        >
          {(Object.keys(FILTER_LABELS) as KindFilter[]).map((key) => (
            <ToggleGroupItem key={key} value={key} className="px-2 sm:px-3">
              {FILTER_LABELS[key]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}

      {/* A kind with no rules has one empty message, where the rules table would be. */}
      {shownRules.length > 0 && upcomingFrom !== undefined && (
        // The heading, the "Show the next" picker and the table stop together at 64rem, so the picker stays by the
        // table on a wide screen. The section is the container the table's columns respond to.
        <section aria-labelledby={`${id}-upcoming`} className="mb-6 @container">
          <div className="max-w-5xl">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 id={`${id}-upcoming`} className="text-lg font-semibold">
                Upcoming
              </h2>
              <div className="flex items-center gap-2">
                <Label htmlFor={`${id}-horizon`} className="whitespace-nowrap">
                  Show the next
                </Label>
                {/* The select's wrapper fills its parent, so this box sets the width and keeps the arrow inside. */}
                <div className="w-32">
                  <NativeSelect
                    id={`${id}-horizon`}
                    value={horizon}
                    onChange={(event) => setHorizon(Number(event.target.value) as (typeof HORIZONS)[number])}
                  >
                    {HORIZONS.map((days) => (
                      <NativeSelectOption key={days} value={days}>
                        {days} days
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              </div>
            </div>
            <UpcomingTable
              occurrences={upcomingOccurrences(shownRules, overdueFrom, addDays(upcomingFrom, horizon))}
              accounts={accountNames}
              horizon={horizon}
            />
          </div>
        </section>
      )}

      <OccurrencesDialog
        rule={rules.find((rule) => rule.id === listingId) ?? null}
        accounts={accounts}
        recurringPayments={rules}
        onClose={() => setListingId(null)}
        // The dialog's rows come from each action's answer, so it does not wait for the page behind to reload: its
        // row actions ignore clicks while one is pending.
        onChanged={() => void onChanged()}
      />

      <RecordAmountDialog
        target={recording}
        onRecord={(amount) => recordEntered(recording!, amount)}
        onClose={() => setRecording(null)}
      />

      <ConfirmDialog
        open={confirmingRule !== undefined}
        title={`Delete recurring payment ${confirmingRule?.name ?? ''}?`}
        confirmLabel="Delete recurring payment"
        pending={pending}
        error={confirmingRule ? error : null}
        onCancel={() => {
          setConfirming(null);
          setError(null);
        }}
        onConfirm={() => {
          if (!confirmingRule) return;
          void run(
            () => apiSend('DELETE', `/api/recurring/${confirmingRule.id}`),
            () => setConfirming(null),
          );
        }}
      >
        {confirmingRule && confirmingRule.paymentCount > 0 ? <p>{keptText(confirmingRule.paymentCount)}</p> : null}
      </ConfirmDialog>

      {rules.length === 0 ? (
        <p className="py-6 text-muted-foreground">No recurring payments yet.</p>
      ) : shownRules.length === 0 ? (
        <p className="py-6 text-muted-foreground">No {FILTER_LABELS[kind].toLowerCase()}.</p>
      ) : (
        // The columns follow the table's own width, not the window's, so the sidebar's width counts. Below 48rem the
        // schedule goes and the row's actions fold into one "…" menu; below 36rem the next date moves under the
        // name; below 24rem the amount's box is 7.5rem and an amount too long for it breaks after its currency code
        // into the second line, which every row has (the account).
        <div className="@container">
          <Table aria-label="Recurring payments" className="table-fixed">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead scope="col">Name</TableHead>
                <TableHead scope="col" className="w-[22%] @max-3xl:hidden">
                  Schedule
                </TableHead>
                <TableHead scope="col" className="w-36 @max-xl:hidden">
                  Next payment
                </TableHead>
                <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right @max-[24rem]:w-34`}>
                  Amount
                </TableHead>
                <TableHead scope="col" className="w-22 @max-3xl:w-15">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shownRules.map((rule) => {
                const account = accountNames.get(rule.accountId);
                const active = rule.status === 'active';
                const overdue = isOverdue(rule, overdueFrom);
                const next = rule.nextDate ? formatDate(rule.nextDate) : 'Ended';
                const items: RowAction[] = [
                  { label: 'Occurrences', icon: ListChecks, onSelect: () => setListingId(rule.id) },
                  ...(rule.nextDate
                    ? [
                        {
                          label: 'Skip next',
                          icon: SkipForward,
                          disabled: pending,
                          onSelect: () => void run(() => apiSend('POST', `/api/recurring/${rule.id}/skip`)),
                        },
                      ]
                    : []),
                  {
                    label: active ? 'Pause' : 'Resume',
                    icon: active ? Pause : Play,
                    disabled: pending,
                    onSelect: () =>
                      void run(() =>
                        apiSend('PATCH', `/api/recurring/${rule.id}`, { status: active ? 'paused' : 'active' }),
                      ),
                  },
                  ...(rule.nextDate ? [{ label: 'Edit', icon: Pencil, onSelect: () => setEditing(rule) }] : []),
                  {
                    label: 'Delete',
                    icon: Trash2,
                    destructive: true,
                    onSelect: () => {
                      setError(null);
                      setConfirming(rule.id);
                    },
                  },
                ];
                return (
                  <TableRow key={rule.id}>
                    <TableCell className="min-w-0">
                      <span className="block truncate font-medium" title={rule.name}>
                        {rule.name}
                      </span>
                      <span className={DETAILS_LINE}>
                        <KindBadge kind={rule.kind} />
                        <InstallmentProgress rule={rule} />
                        <span className={DETAILS_CAPTION}>
                          {account?.name}
                          {rule.autoRecord && ', automatic'}
                          {!active && ', paused'}
                        </span>
                      </span>
                      {/* Below a 36rem table the next date moves under the name. */}
                      <span className="block text-caption text-muted-foreground @xl:hidden">
                        Next: {next}
                        {overdue && <span className="text-destructive"> (overdue)</span>}
                      </span>
                    </TableCell>
                    <TableCell className="truncate @max-3xl:hidden" title={scheduleText(rule)}>
                      {scheduleText(rule)}
                    </TableCell>
                    <TableCell className="tabular-nums @max-xl:hidden">
                      {rule.nextDate ? <time dateTime={rule.nextDate}>{next}</time> : next}
                      {overdue && <span className="block text-caption text-destructive">overdue</span>}
                    </TableCell>
                    <TableCell className="text-right [--amount-box:10rem] @max-[24rem]:[--amount-box:7.5rem]">
                      <Money
                        amount={rule.amount}
                        currency={rule.currencyCode}
                        flow={rule.type === 'income' ? 'in' : 'out'}
                        fit="var(--amount-box)"
                        wrap
                        className="@min-[24rem]:whitespace-nowrap"
                      />
                    </TableCell>
                    <TableCell className="py-1">
                      <RowActions
                        name={`recurring payment ${rule.name}`}
                        primary={
                          rule.nextDate
                            ? {
                                label: 'Record',
                                icon: CircleCheck,
                                disabled: pending,
                                onSelect: () => {
                                  const currency = account?.currencyCode ?? rule.currencyCode;
                                  if (!asksForAmount(rule, currency)) {
                                    void run(() => apiSend('POST', `/api/recurring/${rule.id}/record`));
                                    return;
                                  }
                                  setRecording(amountToRecord(rule, currency, rule.nextDate!));
                                },
                              }
                            : { label: 'Edit', icon: Pencil, onSelect: () => setEditing(rule) }
                        }
                        items={items}
                        collapse
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {accounts.length > 0 && (
        <RecurringSuggestions
          rules={rules}
          accounts={accounts}
          onAdd={(candidate) => {
            setEditing(null);
            setError(null);
            setSuggested(candidate);
          }}
          onDismissed={(signature) => setSuggested((current) => (current?.signature === signature ? null : current))}
        />
      )}
    </>
  );
}

interface UpcomingProps {
  occurrences: ReturnType<typeof upcomingOccurrences>;
  accounts: Map<string, AccountDto>;
  horizon: number;
}

/** Occurrences ahead with their dates and amounts; the month a payment falls in is part of its date. */
function UpcomingTable({ occurrences, accounts, horizon }: UpcomingProps) {
  if (occurrences.length === 0) {
    return <p className="text-muted-foreground">Nothing is due in the next {horizon} days.</p>;
  }
  // Three columns read best close together, so the section stops at 64rem. Between a 48rem and a 64rem section the
  // table is as wide as the rules table below, and the Amount column takes the width and right padding of that
  // table's Amount and actions columns (11rem + 5.5rem), so the amounts line up. Narrower, the Amount column is
  // 11rem with no extra padding. Below 24rem each payment is a list row: the date and the amount on the first line,
  // the name and the account under them, so the name gets the row's whole width.
  return (
    <Table aria-label="Upcoming recurring payments" className="table-fixed @max-[24rem]:block">
      <TableHeader className="@max-[24rem]:hidden">
        <TableRow className="hover:bg-transparent">
          <TableHead scope="col" className="w-26">
            Date
          </TableHead>
          <TableHead scope="col">Name</TableHead>
          <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right @3xl:@max-5xl:w-66 @3xl:@max-5xl:pr-24`}>
            Amount
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="@max-[24rem]:block">
        {occurrences.map(({ rule, date, overdue }) => {
          const account = accounts.get(rule.accountId);
          return (
            <TableRow
              key={`${rule.id}-${date}`}
              className="@max-[24rem]:grid @max-[24rem]:grid-cols-[minmax(0,1fr)_10rem] @max-[24rem]:gap-x-3 @max-[24rem]:p-2"
            >
              <TableCell className="whitespace-nowrap tabular-nums @max-[24rem]:p-0">
                <time dateTime={date}>{formatDate(date)}</time>
                {overdue && <span className="block text-caption text-destructive">overdue</span>}
              </TableCell>
              <TableCell className="@max-[24rem]:col-span-2 @max-[24rem]:row-start-2 @max-[24rem]:p-0">
                <span className="block truncate" title={rule.name}>
                  {rule.name}
                </span>
                <span className={DETAILS_LINE}>
                  <KindBadge kind={rule.kind} />
                  <span className={DETAILS_CAPTION} title={account?.name}>
                    {account?.name}
                  </span>
                </span>
              </TableCell>
              <TableCell className="text-right @max-[24rem]:col-start-2 @max-[24rem]:row-start-1 @max-[24rem]:p-0 @3xl:@max-5xl:pr-24">
                <Money
                  amount={rule.amount}
                  currency={rule.currencyCode}
                  flow={rule.type === 'income' ? 'in' : 'out'}
                  fit={AMOUNT_BOX}
                />
                {rule.variableAmount && <span className="block text-caption text-muted-foreground">Estimated</span>}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
