import { useId, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { apiSend } from '~/lib/api-client';
import {
  CREDIT_LIMIT_HINT,
  CREDIT_LIMIT_INVALID,
  CREDIT_LIMIT_READ_ONLY,
  parseCreditLimit,
  usesCreditLimit,
} from '~/lib/credit-limit';

import { ACCOUNT_CATEGORIES, ACCOUNT_CATEGORY_LABELS } from '@mt/shared';

export interface CurrencyOption {
  code: string;
  name: string;
}

/**
 * The Credit limit field (`name="creditLimit"`). It is editable on the account types that use a limit; another type
 * shows a limit it already has read-only, with a note, and shows nothing when it has none.
 */
export function CreditLimitField({
  id,
  category,
  saved = '',
}: {
  id: string;
  category: string;
  /** The account's saved limit as the field shows it (`amountForInput`), empty for none. */
  saved?: string;
}) {
  const editable = usesCreditLimit(category);
  if (!editable && saved === '') return null;
  const inputId = `${id}-credit-limit`;
  const hintId = `${inputId}-hint`;
  return (
    <Field>
      <FieldLabel htmlFor={inputId}>Credit limit</FieldLabel>
      {editable ? (
        <Input
          key="editable"
          id={inputId}
          name="creditLimit"
          inputMode="decimal"
          placeholder="0.00"
          defaultValue={saved}
          aria-describedby={hintId}
        />
      ) : (
        <Input key="read-only" id={inputId} readOnly value={saved} aria-describedby={hintId} />
      )}
      <p id={hintId} className="text-sm text-muted-foreground">
        {editable ? CREDIT_LIMIT_HINT : CREDIT_LIMIT_READ_ONLY}
      </p>
    </Field>
  );
}

/** The fields of a new account. The page shows it in a dialog, which supplies the title. */
export function AccountForm({
  currencies,
  onCreated,
  onCancel,
}: {
  currencies: CurrencyOption[];
  onCreated: () => void | Promise<void>;
  onCancel?: () => void;
}) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [category, setCategory] = useState('general');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const typedLimit = data.get('creditLimit');
    const creditLimit = typedLimit === null ? undefined : parseCreditLimit(String(typedLimit));
    if (creditLimit === null) {
      setError(CREDIT_LIMIT_INVALID);
      return;
    }
    setError(null);
    setPending(true);
    try {
      await apiSend('POST', '/api/accounts', {
        name: String(data.get('name')),
        category: String(data.get('category')),
        currencyCode: String(data.get('currencyCode')),
        initialBalance: String(data.get('initialBalance')).trim() || '0',
        ...(creditLimit === undefined ? {} : { creditLimit }),
      });
      form.reset();
      setCategory('general');
      await onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <Field>
        <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
        <Input id={`${id}-name`} name="name" required maxLength={255} />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-category`}>Account type</FieldLabel>
        <NativeSelect
          id={`${id}-category`}
          name="category"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        >
          {ACCOUNT_CATEGORIES.map((category) => (
            <NativeSelectOption key={category} value={category}>
              {ACCOUNT_CATEGORY_LABELS[category]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-currency`}>Currency</FieldLabel>
        <NativeSelect id={`${id}-currency`} name="currencyCode" defaultValue="USD" required>
          {currencies.map((currency) => (
            <NativeSelectOption key={currency.code} value={currency.code}>
              {currency.code} - {currency.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-balance`}>Opening balance</FieldLabel>
        <Input id={`${id}-balance`} name="initialBalance" inputMode="decimal" placeholder="0.00" />
      </Field>
      <CreditLimitField id={id} category={category} />
      <FormError message={error} />
      <div className="flex flex-wrap gap-2 pt-2">
        <Button type="submit" disabled={pending}>
          Add account
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
