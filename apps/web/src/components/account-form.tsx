import { useId, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { apiSend } from '~/lib/api-client';

import { ACCOUNT_CATEGORIES, ACCOUNT_CATEGORY_LABELS } from '@mt/shared';

export interface CurrencyOption {
  code: string;
  name: string;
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError(null);
    setPending(true);
    try {
      await apiSend('POST', '/api/accounts', {
        name: String(data.get('name')),
        category: String(data.get('category')),
        currencyCode: String(data.get('currencyCode')),
        initialBalance: String(data.get('initialBalance')).trim() || '0',
      });
      form.reset();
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
        <NativeSelect id={`${id}-category`} name="category" defaultValue="general">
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
