import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { CurrencyOption } from '~/components/account-form';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Checkbox } from '~/components/ui/checkbox';
import { Field, FieldError, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { useLocalToday } from '~/hooks/use-local-today';

import {
  categoryPath,
  DEFAULT_RECURRING_KIND,
  isValidDay,
  occurrenceAt,
  occurrenceCount,
  RECURRENCE_UNITS,
  RECURRING_KINDS,
} from '@mt/shared';
import type { AccountDto, CategoryDto, Recurrence, RecurringKind, RecurringPaymentDto } from '@mt/shared';

export const KIND_LABELS: Record<RecurringKind, string> = {
  subscription: 'Subscription',
  bill: 'Bill',
  installment: 'Installment',
};

/**
 * The API's refusal of an installment's end date in the words of its number of payments, or null when the error is about
 * something else.
 */
function paymentsRefusal(error: string): string | null {
  const paidAfter = /^(\d+) occurrences? after this date/.exec(error)?.[1];
  if (paidAfter) {
    const one = paidAfter === '1';
    return `${paidAfter} ${one ? 'payment is' : 'payments are'} recorded after the last of these. Enter a higher number, or unmatch ${one ? 'it' : 'them'} first.`;
  }
  return /end ?date/i.test(error) ? error.replace(/^endDate: /, '') : null;
}

/** The day of the `count`-th payment, or null when it is past what a date can say. */
function lastPaymentDay(schedule: Recurrence, count: number): string | null {
  try {
    const day = occurrenceAt(schedule, count - 1);
    return isValidDay(day) ? day : null;
  } catch {
    // `toISOString` throws for a time past the range of `Date`.
    return null;
  }
}

/** The number of payments the stored or prefilled end date makes, if the values say enough to count them. */
function paymentTotal({ startDate, unit, interval = 1, endDate }: Partial<RecurringCreateBody>): number | null {
  return startDate && endDate ? occurrenceCount({ startDate, unit: unit ?? 'month', interval }, endDate) : null;
}

const CHECKBOX_LABEL = 'flex items-center gap-2 self-end pb-2 text-sm pointer-coarse:min-h-11 pointer-coarse:pb-0';

/** The body of `POST /api/recurring` as the form sends it. */
export type RecurringCreateBody = Pick<
  RecurringPaymentDto,
  | 'name'
  | 'kind'
  | 'amount'
  | 'currencyCode'
  | 'variableAmount'
  | 'endDate'
  | 'autoRecord'
  | 'accountId'
  | 'categoryId'
  | 'type'
  | 'unit'
  | 'interval'
  | 'startDate'
>;

/** The body of `PATCH /api/recurring/:id`: the fields of a rule that can change. A currency is sent only when changed. */
export type RecurringPatchBody = Pick<
  RecurringCreateBody,
  'name' | 'kind' | 'amount' | 'variableAmount' | 'endDate' | 'autoRecord'
> &
  Partial<Pick<RecurringCreateBody, 'currencyCode'>>;

interface Props {
  /** The rule being edited; without one the form creates a rule. */
  rule?: RecurringPaymentDto | null;
  /** Values the fields of a new rule start with. They are read when the form mounts, so change its `key` to refill. */
  initialValues?: Partial<RecurringCreateBody>;
  accounts: AccountDto[];
  /** The currencies to offer. The accounts' and the rule's own are listed even when missing here. */
  currencies?: CurrencyOption[];
  categories: CategoryDto[];
  pending: boolean;
  error: string | null;
  /** Gets the patch body when editing, the create body otherwise. `reset` puts the fields back to their start. */
  onSubmit: (body: RecurringCreateBody | RecurringPatchBody, reset: () => void) => void;
  onCancel: () => void;
}

/** The card that creates or edits a recurring payment. The caller sends the request. */
export function RecurringForm({
  rule,
  initialValues,
  accounts,
  currencies = [],
  categories,
  pending,
  error,
  onSubmit,
  onCancel,
}: Props) {
  const id = useId();
  const today = useLocalToday();
  const nameField = useRef<HTMLInputElement>(null);
  const values: Partial<RecurringCreateBody> = rule ?? initialValues ?? {};
  const selectable = categories.filter((c) => c.type === 'custom' && !c.archived);
  const initialKind = values.kind ?? DEFAULT_RECURRING_KIND;
  const storedTotal = rule ? rule.occurrenceTotal : paymentTotal(values);

  // The kind decides which fields show; the number of payments can be too large to turn into a date; a varying amount
  // and auto-record exclude each other; the currency follows the account until one is chosen. All start over when the
  // form moves to another rule.
  const formKey = rule?.id ?? 'new';
  const blank = {
    formKey,
    kind: initialKind,
    tooMany: false,
    accountId: values.accountId ?? accounts[0]?.id,
    currency: values.currencyCode ?? null,
    varies: values.variableAmount ?? false,
    auto: values.autoRecord ?? false,
  };
  const [state, setState] = useState(blank);
  if (state.formKey !== formKey) setState(blank);
  const installment = state.kind === 'installment';
  const currency = state.currency ?? accounts.find((account) => account.id === state.accountId)?.currencyCode ?? '';
  const listed = new Set(currencies.map((option) => option.code));
  const unlisted = [...accounts.map((account) => account.currencyCode), currency].filter(
    (code) => code && !listed.has(code),
  );
  const currencyOptions = [...currencies, ...[...new Set(unlisted)].map((code) => ({ code, name: undefined }))].sort(
    (a, b) => a.code.localeCompare(b.code),
  );
  // A subscription has a fixed price, so only the other kinds can have a varying amount.
  const variableAmount = state.kind !== 'subscription' && state.varies;
  // Each box is disabled while the other is ticked. A stored rule with both stays editable, so one can be unticked.
  const variesBlocked = state.auto && !variableAmount;
  const autoBlocked = variableAmount && !state.auto;
  const blockedReason = state.kind !== 'subscription' && (variesBlocked || autoBlocked) ? `${id}-exclusive` : undefined;
  const refusal = installment && error ? paymentsRefusal(error) : null;
  const paymentsError = state.tooMany ? 'Too many payments for this schedule.' : refusal;
  // A payment linked to the rule can sit after its end date, so the paid count alone could exceed the stored number.
  const paid = rule?.paymentCount ?? 0;
  const minPayments = Math.max(1, Math.min(paid, rule?.occurrenceTotal ?? paid));

  // The form is reused for editing and filled from a suggestion, so focus moves into it when either is picked
  // (WCAG 2.4.3).
  const prefilled = initialValues !== undefined;
  useEffect(() => {
    if (rule || prefilled) nameField.current?.focus();
  }, [rule, prefilled]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    let endDate = text('endDate') || null;
    if (installment) {
      const count = Number(text('payments'));
      // An unchanged number keeps the stored date, which may fall between two payments.
      if (rule?.endDate && count === rule.occurrenceTotal) {
        endDate = rule.endDate;
      } else {
        // A rule's schedule is fixed and its fields are disabled, so the form data does not carry them.
        endDate = lastPaymentDay(
          rule ?? {
            startDate: text('startDate'),
            unit: text('unit') as RecurringCreateBody['unit'],
            interval: Number(text('interval')),
          },
          count,
        );
        if (!endDate) {
          setState({ ...state, tooMany: true });
          (form.elements.namedItem('payments') as HTMLInputElement).focus();
          return;
        }
      }
    }
    setState({ ...state, tooMany: false });
    const shared = {
      name: text('name'),
      kind: text('kind') as RecurringKind,
      amount: text('amount'),
      variableAmount,
      endDate,
      autoRecord: state.auto,
    };
    onSubmit(
      rule
        ? // The API takes a currency only together with the amount, which `shared` always carries.
          { ...shared, ...(currency !== rule.currencyCode && { currencyCode: currency }) }
        : {
            ...shared,
            currencyCode: currency,
            accountId: text('accountId'),
            categoryId: text('categoryId') || null,
            type: text('type') as RecurringCreateBody['type'],
            unit: text('unit') as RecurringCreateBody['unit'],
            interval: Number(text('interval')),
            startDate: text('startDate'),
          },
      () => form.reset(),
    );
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          {rule ? `Edit recurring payment ${rule.name}` : 'Add recurring payment'}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form
          key={formKey}
          onSubmit={handleSubmit}
          onReset={() => setState(blank)}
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
              defaultValue={values.name ?? ''}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-amount`}>{variableAmount ? 'Estimated amount' : 'Payment amount'}</FieldLabel>
            <Input id={`${id}-amount`} name="amount" inputMode="decimal" required defaultValue={values.amount ?? ''} />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-currency`}>Currency</FieldLabel>
            <NativeSelect
              id={`${id}-currency`}
              value={currency}
              onChange={(event) => setState({ ...state, currency: event.target.value })}
            >
              {currencyOptions.map(({ code, name }) => (
                <NativeSelectOption key={code} value={code}>
                  {name ? `${code} - ${name}` : code}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-account`}>Pay from account</FieldLabel>
            <NativeSelect
              id={`${id}-account`}
              name="accountId"
              disabled={!!rule}
              defaultValue={values.accountId ?? accounts[0]?.id}
              onChange={(event) => setState({ ...state, accountId: event.target.value })}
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
            <NativeSelect id={`${id}-type`} name="type" disabled={!!rule} defaultValue={values.type ?? 'expense'}>
              <NativeSelectOption value="expense">Expense</NativeSelectOption>
              <NativeSelectOption value="income">Income</NativeSelectOption>
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-kind`}>Kind</FieldLabel>
            <NativeSelect
              id={`${id}-kind`}
              name="kind"
              defaultValue={initialKind}
              onChange={(event) => {
                const kind = event.target.value as RecurringKind;
                // A subscription drops the tick, so it cannot come back next to an auto-record chosen meanwhile.
                setState({ ...state, kind, varies: kind !== 'subscription' && state.varies, tooMany: false });
              }}
            >
              {RECURRING_KINDS.map((kind) => (
                <NativeSelectOption key={kind} value={kind}>
                  {KIND_LABELS[kind]}
                </NativeSelectOption>
              ))}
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
              disabled={!!rule}
              defaultValue={values.interval ?? 1}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-unit`}>Repeat unit</FieldLabel>
            <NativeSelect id={`${id}-unit`} name="unit" disabled={!!rule} defaultValue={values.unit ?? 'month'}>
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
              disabled={!!rule}
              defaultValue={values.startDate ?? today ?? ''}
            />
          </Field>
          {installment ? (
            <Field data-invalid={paymentsError ? true : undefined}>
              <FieldLabel htmlFor={`${id}-payments`}>Number of payments</FieldLabel>
              <Input
                key="payments"
                id={`${id}-payments`}
                name="payments"
                type="number"
                min={minPayments}
                onChange={() => state.tooMany && setState({ ...state, tooMany: false })}
                required
                defaultValue={storedTotal ?? ''}
                aria-invalid={paymentsError ? true : undefined}
                aria-describedby={paymentsError ? `${id}-payments-error` : undefined}
              />
              {paymentsError && <FieldError id={`${id}-payments-error`}>{paymentsError}</FieldError>}
            </Field>
          ) : (
            <Field>
              <FieldLabel htmlFor={`${id}-end`}>Last payment date</FieldLabel>
              <Input key="end" id={`${id}-end`} name="endDate" type="date" defaultValue={values.endDate ?? ''} />
            </Field>
          )}
          {selectable.length > 0 && !rule && (
            <Field>
              <FieldLabel htmlFor={`${id}-category`}>Payment category</FieldLabel>
              <NativeSelect id={`${id}-category`} name="categoryId" defaultValue={values.categoryId ?? ''}>
                <NativeSelectOption value="">No category</NativeSelectOption>
                {selectable.map((category) => (
                  <NativeSelectOption key={category.id} value={category.id}>
                    {categoryPath(category.id, categories)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          )}
          {state.kind !== 'subscription' && (
            <label className={CHECKBOX_LABEL}>
              <Checkbox
                checked={state.varies}
                disabled={variesBlocked}
                aria-describedby={variesBlocked ? blockedReason : undefined}
                onCheckedChange={(checked) => setState({ ...state, varies: checked === true })}
              />
              Amount varies
            </label>
          )}
          <label className={CHECKBOX_LABEL}>
            <Checkbox
              checked={state.auto}
              disabled={autoBlocked}
              aria-describedby={autoBlocked ? blockedReason : undefined}
              onCheckedChange={(checked) => setState({ ...state, auto: checked === true })}
            />
            Record automatically when due
          </label>
          {blockedReason && (
            <p id={blockedReason} className="self-end pb-2 text-sm text-muted-foreground">
              A varying amount cannot be recorded automatically.
            </p>
          )}
          <div className="flex items-end gap-2">
            <Button type="submit" variant="outline" disabled={pending}>
              {rule ? 'Save payment' : 'Add payment'}
            </Button>
            {(rule || prefilled) && (
              <Button type="button" variant="outline" onClick={onCancel}>
                Cancel
              </Button>
            )}
          </div>
        </form>
        <FormError message={refusal ? null : error} />
      </CardContent>
    </Card>
  );
}
