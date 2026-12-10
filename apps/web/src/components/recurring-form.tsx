import { useEffect, useId, useRef, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Checkbox } from '~/components/ui/checkbox';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { useLocalToday } from '~/hooks/use-local-today';

import { categoryPath, DEFAULT_RECURRING_KIND, RECURRENCE_UNITS, RECURRING_KINDS } from '@mt/shared';
import type { AccountDto, CategoryDto, RecurringKind, RecurringPaymentDto } from '@mt/shared';

const KIND_LABELS: Record<RecurringKind, string> = {
  subscription: 'Subscription',
  bill: 'Bill',
  installment: 'Installment',
};

/** The body of `POST /api/recurring` as the form sends it. */
export type RecurringCreateBody = Pick<
  RecurringPaymentDto,
  | 'name'
  | 'kind'
  | 'amount'
  | 'endDate'
  | 'autoRecord'
  | 'accountId'
  | 'categoryId'
  | 'type'
  | 'unit'
  | 'interval'
  | 'startDate'
>;

/** The body of `PATCH /api/recurring/:id`: the fields of a rule that can change. */
export type RecurringPatchBody = Pick<RecurringCreateBody, 'name' | 'kind' | 'amount' | 'endDate' | 'autoRecord'>;

interface Props {
  /** The rule being edited; without one the form creates a rule. */
  rule?: RecurringPaymentDto | null;
  /** Values the fields of a new rule start with. They are read when the form mounts, so change its `key` to refill. */
  initialValues?: Partial<RecurringCreateBody>;
  accounts: AccountDto[];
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

  // The form is reused for editing, so focus moves into it when a rule is picked (WCAG 2.4.3).
  useEffect(() => {
    if (rule) nameField.current?.focus();
  }, [rule]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    const shared = {
      name: text('name'),
      kind: text('kind') as RecurringKind,
      amount: text('amount'),
      endDate: text('endDate') || null,
      autoRecord: data.get('autoRecord') === 'on',
    };
    onSubmit(
      rule
        ? shared
        : {
            ...shared,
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
          key={rule?.id ?? 'new'}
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
              defaultValue={values.name ?? ''}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-amount`}>Payment amount</FieldLabel>
            <Input id={`${id}-amount`} name="amount" inputMode="decimal" required defaultValue={values.amount ?? ''} />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-account`}>Pay from account</FieldLabel>
            <NativeSelect
              id={`${id}-account`}
              name="accountId"
              disabled={!!rule}
              defaultValue={values.accountId ?? accounts[0]?.id}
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
            <NativeSelect id={`${id}-kind`} name="kind" defaultValue={values.kind ?? DEFAULT_RECURRING_KIND}>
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
          <Field>
            <FieldLabel htmlFor={`${id}-end`}>Last payment date</FieldLabel>
            <Input id={`${id}-end`} name="endDate" type="date" defaultValue={values.endDate ?? ''} />
          </Field>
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
          <label className="flex items-center gap-2 self-end pb-2 text-sm pointer-coarse:min-h-11 pointer-coarse:pb-0">
            <Checkbox name="autoRecord" defaultChecked={values.autoRecord ?? false} />
            Record automatically when due
          </label>
          <div className="flex items-end gap-2">
            <Button type="submit" variant="outline" disabled={pending}>
              {rule ? 'Save payment' : 'Add payment'}
            </Button>
            {rule && (
              <Button type="button" variant="outline" onClick={onCancel}>
                Cancel
              </Button>
            )}
          </div>
        </form>
        <FormError message={error} />
      </CardContent>
    </Card>
  );
}
