import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { FormError } from '~/components/form-error';
import { OriginalAmountFields, type OriginalAmountValue } from '~/components/original-amount-fields';
import { TagCheckboxes } from '~/components/tag-checkboxes';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Checkbox } from '~/components/ui/checkbox';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Switch } from '~/components/ui/switch';
import { useLocalToday } from '~/hooks/use-local-today';
import { apiSend } from '~/lib/api-client';
import { MAX_TAGS, pickCategory, selectedTagIds, tagSelection, toggleTag } from '~/lib/category-tags';
import { amountForInput } from '~/lib/format';
import { localToday } from '~/lib/local-date';
import { originalPair } from '~/lib/original-amount';
import { readTransactionForm, type TransactionFormValues } from '~/lib/transaction-templates';
import { cn } from '~/lib/utils';

import {
  categoryPath,
  type AccountDto,
  type CategoryDto,
  type CurrencyDto,
  type PayeeDto,
  type TagDto,
  type TransactionDto,
} from '@mt/shared';

interface Props {
  accounts: AccountDto[];
  categories: CategoryDto[];
  /** Tags that can be put on the transaction; the field is hidden without any. */
  tags?: TagDto[];
  /** Payees that can be set on the transaction; the field is hidden without any. */
  payees?: PayeeDto[];
  /** Currencies an original amount can be in; the field is hidden without any. */
  currencies?: CurrencyDto[];
  /** When set the form edits this transaction; its account cannot change. */
  transaction?: TransactionDto;
  /** Account preselected in create mode. */
  defaultAccountId?: string;
  /** Field values to start the form with in create mode, such as those of an applied template. */
  initial?: TransactionFormValues;
  /** Gives a host the form element, to read its current values (see `readTransactionForm`). */
  formRef?: RefObject<HTMLFormElement | null>;
  onDone: () => void | Promise<void>;
  onCancel?: () => void;
  /** Renders only the form, for a host (such as a dialog) that supplies the frame and the title. */
  bare?: boolean;
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** Dialog `onOpenAutoFocus` handler: focuses the amount once the dialog is open, after a menu or button has handed focus back. */
export function focusAmountOnOpen(event: Event) {
  event.preventDefault();
  (event.currentTarget as HTMLElement).querySelector<HTMLElement>('[name="amount"]')?.focus();
}

export function TransactionForm({
  accounts,
  categories,
  tags = [],
  payees = [],
  currencies = [],
  transaction,
  defaultAccountId,
  initial,
  formRef,
  onDone,
  onCancel,
  bare = false,
}: Props) {
  const id = useId();
  const today = useLocalToday();
  const editing = transaction !== undefined;
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const amountField = useRef<HTMLInputElement>(null);
  const [planned, setPlanned] = useState(transaction?.isPlanned ?? false);
  const [excluded, setExcluded] = useState(transaction?.excludeFromStats ?? false);
  const [selectedAccountId, setSelectedAccountId] = useState(
    transaction?.accountId ?? initial?.accountId ?? defaultAccountId ?? accounts[0]?.id,
  );

  const storedOriginal: OriginalAmountValue = {
    currency: transaction?.originalCurrencyCode ?? '',
    amount: amountForInput(transaction?.originalAmount ?? '', transaction?.originalCurrencyCode ?? ''),
  };
  const [original, setOriginal] = useState(storedOriginal);
  const startingTagIds = transaction?.tagIds ?? initial?.tagIds ?? [];
  const [ticks, setTicks] = useState(() => tagSelection(startingTagIds));
  const [originalMissing, setOriginalMissing] = useState<keyof OriginalAmountValue | null>(null);
  const tagGroup = useRef<HTMLFieldSetElement>(null);
  const [tagsRefused, setTagsRefused] = useState(false);
  const excessTags = selectedTagIds(ticks).length - MAX_TAGS;

  // The edit form appears on demand, so focus moves into it (WCAG 2.4.3).
  useEffect(() => {
    if (editing) amountField.current?.focus();
  }, [editing]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(event.currentTarget);
    const { date, categoryId, accountId, tagIds, payeeId, ...fields } = readTransactionForm(data);
    // An edit that leaves the account and both fields alone sends neither.
    const originalTouched =
      currencies.length > 0 &&
      (!transaction ||
        accountId !== transaction.accountId ||
        original.currency !== storedOriginal.currency ||
        original.amount !== storedOriginal.amount);
    // The select's value, which is empty when the chosen currency is the account's own.
    const currency = String(data.get('originalCurrency') ?? '');
    const pair = originalTouched ? originalPair(currency, original.amount) : undefined;
    if (pair === null) {
      const missing = currency ? 'amount' : 'currency';
      setOriginalMissing(missing);
      form
        .querySelector<HTMLElement>(`[name="${missing === 'amount' ? 'originalAmount' : 'originalCurrency'}"]`)
        ?.focus();
      return;
    }
    setError(null);
    setTagsRefused(tagIds.length > MAX_TAGS);
    if (tagIds.length > MAX_TAGS) {
      tagGroup.current?.focus();
      return;
    }
    setPending(true);
    try {
      if (transaction) {
        // Only changed fields are sent, so an edit that keeps the date keeps the exact time of day too.
        const changed: Record<string, unknown> = {};
        if (fields.type !== transaction.type) changed.type = fields.type;
        if (fields.amount !== transaction.amount) changed.amount = fields.amount;
        if (fields.note !== transaction.note) changed.note = fields.note;
        if (accountId !== transaction.accountId) changed.accountId = accountId;
        if (categoryId !== transaction.categoryId) changed.categoryId = categoryId;
        if (date !== transaction.time.slice(0, 10)) changed.time = `${date}T12:00:00.000Z`;
        if (excluded !== (transaction.excludeFromStats ?? false)) changed.excludeFromStats = excluded;
        // Turning "Planned" off confirms the transaction: a future date becomes today, a date that has come is kept.
        if (transaction.isPlanned && !planned) {
          changed.isPlanned = false;
          if (date > localToday()) changed.time = `${localToday()}T12:00:00.000Z`;
        }
        // The pickers exist only when there is something to pick, so their fields are never sent otherwise.
        if (payees.length > 0 && payeeId !== transaction.payeeId) changed.payeeId = payeeId;
        if (tags.length > 0 && !sameIds(tagIds, transaction.tagIds)) changed.tagIds = tagIds;
        if (
          pair &&
          (original.amount !== storedOriginal.amount || pair.originalCurrencyCode !== transaction.originalCurrencyCode)
        )
          Object.assign(changed, pair);
        // One request saves the row and its labels atomically.
        if (Object.keys(changed).length > 0) await apiSend('PATCH', `/api/transactions/${transaction.id}`, changed);
      } else {
        await apiSend('POST', '/api/transactions', {
          accountId,
          ...fields,
          categoryId,
          time: `${date}T12:00:00.000Z`,
          ...(payeeId && { payeeId }),
          ...(tagIds.length > 0 && { tagIds }),
          ...(planned && { isPlanned: true }),
          ...(excluded && { excludeFromStats: true }),
          ...(pair?.originalAmount && pair),
        });
        form.reset();
        // After the reset, which makes each checkbox report its first state as a change.
        setTicks(tagSelection(startingTagIds));
        setPlanned(false);
        setExcluded(false);
        setOriginal({ currency: '', amount: '' });
        setSelectedAccountId(defaultAccountId ?? accounts[0]?.id);
      }
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  // Archived categories cannot be picked for new entries, but the one already on the transaction stays selectable.
  const selectable = categories.filter((c) => c.type === 'custom' && (!c.archived || c.id === transaction?.categoryId));
  const selectedAccount = accounts.find((a) => a.id === selectedAccountId);
  // The parts of a split add up to the amount, so the amount is fixed until the split is removed.
  const divided = editing && transaction.splits.length > 0;
  const currencyChanged =
    editing && selectedAccount !== undefined && selectedAccount.currencyCode !== transaction.currencyCode;

  const form = (
    // In a dialog three columns at most, so dates and account names stay readable; on a page card six fit.
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      className={cn('grid gap-4 sm:grid-cols-2', bare ? 'lg:grid-cols-3' : 'lg:grid-cols-6')}
    >
      <Field>
        <FieldLabel htmlFor={`${id}-account`}>Account</FieldLabel>
        <NativeSelect
          id={`${id}-account`}
          name="accountId"
          value={selectedAccountId}
          onChange={(event) => setSelectedAccountId(event.target.value)}
          required
        >
          {accounts.map((account) => (
            <NativeSelectOption key={account.id} value={account.id}>
              {account.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {currencyChanged && (
          <p className="text-sm text-muted-foreground">
            This account uses {selectedAccount?.currencyCode}. Enter the amount in that currency.
          </p>
        )}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-type`}>Type</FieldLabel>
        <NativeSelect id={`${id}-type`} name="type" defaultValue={transaction?.type ?? initial?.type ?? 'expense'}>
          <NativeSelectOption value="expense">Expense</NativeSelectOption>
          <NativeSelectOption value="income">Income</NativeSelectOption>
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-amount`}>Amount</FieldLabel>
        <Input
          id={`${id}-amount`}
          name="amount"
          inputMode="decimal"
          required
          defaultValue={transaction?.amount ?? initial?.amount}
          readOnly={divided}
          aria-describedby={divided ? `${id}-amount-hint` : undefined}
          ref={amountField}
        />
        {divided && (
          <p id={`${id}-amount-hint`} className="text-sm text-muted-foreground">
            Remove the split to change the amount.
          </p>
        )}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-date`}>Date</FieldLabel>
        <Input
          id={`${id}-date`}
          name="date"
          type="date"
          required
          defaultValue={transaction?.time.slice(0, 10) ?? initial?.date ?? today ?? ''}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-category`}>Category</FieldLabel>
        <NativeSelect
          id={`${id}-category`}
          name="categoryId"
          defaultValue={transaction?.categoryId ?? initial?.categoryId ?? ''}
          onChange={(event) => {
            const picked = categories.find((c) => c.id === event.target.value);
            setTicks((current) => pickCategory(current, picked?.defaultTagIds ?? []));
          }}
        >
          <NativeSelectOption value="">No category</NativeSelectOption>
          {selectable.map((category) => (
            <NativeSelectOption key={category.id} value={category.id}>
              {categoryPath(category.id, categories)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-note`}>Note</FieldLabel>
        <Input id={`${id}-note`} name="note" maxLength={2048} defaultValue={transaction?.note ?? initial?.note ?? ''} />
      </Field>
      {payees.length > 0 && (
        <Field>
          <FieldLabel htmlFor={`${id}-payee`}>Payee</FieldLabel>
          <NativeSelect id={`${id}-payee`} name="payeeId" defaultValue={transaction?.payeeId ?? initial?.payeeId ?? ''}>
            <NativeSelectOption value="">No payee</NativeSelectOption>
            {payees.map((payee) => (
              <NativeSelectOption key={payee.id} value={payee.id}>
                {payee.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      )}
      {tags.length > 0 && (
        <TagCheckboxes
          legend="Tags"
          name="tagId"
          tags={tags}
          selected={selectedTagIds(ticks)}
          onToggle={(tagId, checked) => setTicks((current) => toggleTag(current, tagId, checked))}
          ref={tagGroup}
          error={
            tagsRefused && excessTags > 0
              ? `A transaction can have up to ${MAX_TAGS} tags. Untick ${excessTags}.`
              : null
          }
          className="col-span-full"
        />
      )}
      {currencies.length > 0 && (
        <OriginalAmountFields
          currencies={currencies}
          accountCurrency={selectedAccount?.currencyCode}
          value={original}
          missing={originalMissing}
          onChange={(value) => {
            setOriginalMissing(null);
            setOriginal(value);
          }}
        />
      )}
      <div className="col-span-full flex flex-wrap items-center gap-x-6 gap-y-3">
        {/* A real transaction is never made planned again, so the switch exists only to confirm a planned one. */}
        {(!editing || transaction.isPlanned) && (
          <div className="grid gap-1">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Switch checked={planned} onCheckedChange={setPlanned} aria-describedby={`${id}-planned-hint`} />
              Planned
            </label>
            <p id={`${id}-planned-hint`} className="text-sm text-muted-foreground">
              {editing
                ? 'Turn off to confirm it. A future date becomes now.'
                : 'It does not change the balance until you confirm it.'}
            </p>
          </div>
        )}
        <div className="grid gap-1">
          <label className="flex items-center gap-2 text-sm font-medium">
            <Checkbox
              checked={excluded}
              onCheckedChange={(checked) => setExcluded(checked === true)}
              aria-describedby={`${id}-exclude-hint`}
            />
            Exclude from statistics
          </label>
          <p id={`${id}-exclude-hint`} className="text-sm text-muted-foreground">
            It still changes the balance.
          </p>
        </div>
      </div>
      <div className="col-span-full grid gap-4">
        <FormError message={error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {editing ? 'Save changes' : 'Add transaction'}
          </Button>
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      </div>
    </form>
  );
  if (bare) return form;

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          {editing ? 'Edit transaction' : 'Add transaction'}
        </CardTitle>
      </CardHeader>
      <CardContent>{form}</CardContent>
    </Card>
  );
}
