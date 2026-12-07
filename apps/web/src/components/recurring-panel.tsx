import { CircleCheck, ListChecks, Pause, Pencil, Play, SkipForward, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { OccurrencesDialog } from '~/components/occurrences-dialog';
import { ConfirmDialog, RowActions, type RowAction } from '~/components/row-actions';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Checkbox } from '~/components/ui/checkbox';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { useLocalToday } from '~/hooks/use-local-today';
import { apiSend } from '~/lib/api-client';
import { formatDate } from '~/lib/format';
import { scheduleText } from '~/lib/recurrence-text';
import { addDays, isOverdue, overdueBefore, upcomingOccurrences } from '~/lib/upcoming';

import { categoryPath, RECURRENCE_UNITS } from '@mt/shared';
import type { AccountDto, CategoryDto, RecurringPaymentDto } from '@mt/shared';

interface Props {
  rules: RecurringPaymentDto[];
  accounts: AccountDto[];
  categories: CategoryDto[];
  onChanged: () => void | Promise<void>;
  /**
   * The day the rules were loaded on, as `YYYY-MM-DD`. The upcoming list counts its days from it while the user's
   * local date is still unknown (in the server render and while the page hydrates), so both render the same rows;
   * without it the list waits for the local date.
   */
  loadedOn?: string;
}

const HORIZONS = [30, 90, 365] as const;

/** What deleting a rule does to the transactions that pay it. */
function keptText(count: number): string {
  return count === 1
    ? 'Its 1 recorded or matched transaction is kept.'
    : `Its ${count} recorded or matched transactions are kept.`;
}

/** Adds, edits, records, skips, pauses and deletes recurring payments, and lists their occurrences. */
export function RecurringPanel({ rules, accounts, categories, onChanged, loadedOn }: Props) {
  const id = useId();
  const today = useLocalToday();
  const nameField = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<RecurringPaymentDto | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [listingId, setListingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [horizon, setHorizon] = useState<(typeof HORIZONS)[number]>(30);
  const accountNames = new Map(accounts.map((a) => [a.id, a]));
  const selectable = categories.filter((c) => c.type === 'custom' && !c.archived);
  const confirmingRule = rules.find((rule) => rule.id === confirming);
  // Overdue labels follow the user's local date, so the rules table and the upcoming list agree with the form's
  // default first date. While that date is unknown, a date before the day before `loadedOn` is labelled, as it is
  // overdue in every time zone; the day before `loadedOn` and later get their label after hydration. A narrow upcoming
  // list stacks the label under the date and grows, so the server render already labels most overdue rows.
  const overdueFrom = overdueBefore(today, loadedOn);
  const upcomingFrom = today ?? loadedOn;

  // The form is reused for editing, so focus moves into it when a rule is picked (WCAG 2.4.3).
  useEffect(() => {
    if (editing) nameField.current?.focus();
  }, [editing]);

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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    const shared = {
      name: text('name'),
      amount: text('amount'),
      endDate: text('endDate') || null,
      autoRecord: data.get('autoRecord') === 'on',
    };
    void run(
      () =>
        editing
          ? apiSend('PATCH', `/api/recurring/${editing.id}`, shared)
          : apiSend('POST', '/api/recurring', {
              ...shared,
              accountId: text('accountId'),
              categoryId: text('categoryId') || null,
              type: text('type'),
              unit: text('unit'),
              interval: Number(text('interval')),
              startDate: text('startDate'),
            }),
      () => {
        setEditing(null);
        form.reset();
      },
    );
  }

  return (
    <>
      {accounts.length === 0 ? (
        <p className="mb-6 text-muted-foreground">Add an account first to schedule payments.</p>
      ) : (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle role="heading" aria-level={2} className="text-lg">
              {editing ? `Edit recurring payment ${editing.name}` : 'Add recurring payment'}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form
              key={editing?.id ?? 'new'}
              onSubmit={handleSubmit}
              className="grid max-w-5xl gap-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              <Field>
                <FieldLabel htmlFor={`${id}-name`}>Payment name</FieldLabel>
                <Input
                  id={`${id}-name`}
                  name="name"
                  ref={nameField}
                  required
                  maxLength={200}
                  defaultValue={editing?.name ?? ''}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-amount`}>Payment amount</FieldLabel>
                <Input
                  id={`${id}-amount`}
                  name="amount"
                  inputMode="decimal"
                  required
                  defaultValue={editing?.amount ?? ''}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-account`}>Pay from account</FieldLabel>
                <NativeSelect
                  id={`${id}-account`}
                  name="accountId"
                  disabled={!!editing}
                  defaultValue={editing?.accountId ?? accounts[0]?.id}
                >
                  {accounts.map((account) => (
                    <NativeSelectOption key={account.id} value={account.id}>
                      {account.name} ({account.currencyCode})
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-type`}>Payment type</FieldLabel>
                <NativeSelect
                  id={`${id}-type`}
                  name="type"
                  disabled={!!editing}
                  defaultValue={editing?.type ?? 'expense'}
                >
                  <NativeSelectOption value="expense">Expense</NativeSelectOption>
                  <NativeSelectOption value="income">Income</NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-interval`}>Repeat every</FieldLabel>
                <Input
                  id={`${id}-interval`}
                  name="interval"
                  type="number"
                  min={1}
                  max={366}
                  required
                  disabled={!!editing}
                  defaultValue={editing?.interval ?? 1}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-unit`}>Repeat unit</FieldLabel>
                <NativeSelect
                  id={`${id}-unit`}
                  name="unit"
                  disabled={!!editing}
                  defaultValue={editing?.unit ?? 'month'}
                >
                  {RECURRENCE_UNITS.map((unit) => (
                    <NativeSelectOption key={unit} value={unit}>
                      {unit}(s)
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-start`}>First payment date</FieldLabel>
                <Input
                  id={`${id}-start`}
                  name="startDate"
                  type="date"
                  required
                  disabled={!!editing}
                  defaultValue={editing?.startDate ?? today ?? ''}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-end`}>Last payment date</FieldLabel>
                <Input id={`${id}-end`} name="endDate" type="date" defaultValue={editing?.endDate ?? ''} />
              </Field>
              {selectable.length > 0 && !editing && (
                <Field>
                  <FieldLabel htmlFor={`${id}-category`}>Payment category</FieldLabel>
                  <NativeSelect id={`${id}-category`} name="categoryId" defaultValue="">
                    <NativeSelectOption value="">No category</NativeSelectOption>
                    {selectable.map((category) => (
                      <NativeSelectOption key={category.id} value={category.id}>
                        {categoryPath(category.id, categories)}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
              )}
              <label className="flex items-center gap-2 self-end pb-2 text-sm pointer-coarse:min-h-11 pointer-coarse:pb-0">
                <Checkbox name="autoRecord" defaultChecked={editing?.autoRecord ?? false} />
                Record automatically when due
              </label>
              <div className="flex items-end gap-2">
                <Button type="submit" variant="outline" disabled={pending}>
                  {editing ? 'Save payment' : 'Add payment'}
                </Button>
                {editing && (
                  <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                )}
              </div>
            </form>
            <FormError message={error} />
          </CardContent>
        </Card>
      )}

      {rules.length > 0 && upcomingFrom !== undefined && (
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
              occurrences={upcomingOccurrences(rules, overdueFrom, addDays(upcomingFrom, horizon))}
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
              {rules.map((rule) => {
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
                      <span className="block truncate text-caption text-muted-foreground">
                        {account?.name}
                        {rule.autoRecord && ', automatic'}
                        {!active && ', paused'}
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
                        currency={account?.currencyCode ?? 'USD'}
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
                                onSelect: () => void run(() => apiSend('POST', `/api/recurring/${rule.id}/record`)),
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
                <span className="block truncate text-caption text-muted-foreground" title={account?.name}>
                  {account?.name}
                </span>
              </TableCell>
              <TableCell className="text-right @max-[24rem]:col-start-2 @max-[24rem]:row-start-1 @max-[24rem]:p-0 @3xl:@max-5xl:pr-24">
                <Money
                  amount={rule.amount}
                  currency={account?.currencyCode ?? 'USD'}
                  flow={rule.type === 'income' ? 'in' : 'out'}
                  fit={AMOUNT_BOX}
                />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
