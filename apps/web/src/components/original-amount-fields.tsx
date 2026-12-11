import { useId, useState } from 'react';
import { Button } from '~/components/ui/button';
import { Field, FieldError, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { ApiError, apiGet } from '~/lib/api-client';
import { originalFromRate } from '~/lib/original-amount';
import { cn } from '~/lib/utils';

import type { CurrencyDto } from '@mt/shared';

const MISSING = {
  currency: 'Choose the original currency, or clear the original amount.',
  amount: 'Enter the original amount, or set the currency to None.',
};

export interface OriginalAmountValue {
  currency: string;
  amount: string;
}

/**
 * The transaction form's optional original amount: what was actually paid, in a currency other than the account's.
 * "Fill from rate" converts the form's amount at the rate of the form's date.
 */
export function OriginalAmountFields({
  currencies,
  accountCurrency,
  value,
  missing,
  onChange,
}: {
  currencies: CurrencyDto[];
  accountCurrency: string | undefined;
  value: OriginalAmountValue;
  /** The field a save was refused for, because only the other one is filled in. */
  missing: keyof OriginalAmountValue | null;
  onChange: (value: OriginalAmountValue) => void;
}) {
  const id = useId();
  const [message, setMessage] = useState<{ text: string; failed?: boolean } | null>(null);
  const invalid = (field: keyof OriginalAmountValue) =>
    missing === field ? { 'aria-invalid': true, 'aria-describedby': `${id}-${field}-error` } : {};
  const offered = currencies
    .filter((currency) => currency.code !== accountCurrency)
    .sort((a, b) => a.code.localeCompare(b.code));

  const change = (next: Partial<OriginalAmountValue>) => {
    setMessage(null);
    onChange({ ...value, ...next });
  };

  async function fillFromRate(form: HTMLFormElement) {
    // What the rate is applied to; an answer that arrives after any of it changed is dropped.
    const read = () => {
      const data = new FormData(form);
      return ['accountId', 'amount', 'date', 'originalCurrency', 'originalAmount'].map((name) =>
        String(data.get(name)),
      );
    };
    const asked = read();
    const [, amount = '', date = ''] = asked;
    const currency = offered.find((c) => c.code === value.currency);
    if (!currency || !accountCurrency) return setMessage({ text: 'Choose the original currency first.' });
    if (originalFromRate(amount, '1', 0) === null) return setMessage({ text: 'Enter the amount first.' });
    if (!date) return setMessage({ text: 'Enter the date first.' });
    setMessage(null);
    const unchanged = () => read().join('\n') === asked.join('\n');
    try {
      const query = new URLSearchParams({ base: accountCurrency, quote: currency.code, date });
      const { rate } = await apiGet<{ rate: string }>(`/api/rates?${query}`);
      if (unchanged()) onChange({ ...value, amount: originalFromRate(amount, rate, currency.decimals) ?? '' });
    } catch (error) {
      if (!unchanged()) return;
      if (error instanceof ApiError && error.status === 404) {
        onChange({ ...value, amount: '' });
        setMessage({ text: 'No rate for that day' });
      } else {
        setMessage({ text: 'Could not get the rate. Try again or type the amount.', failed: true });
      }
    }
  }

  return (
    <fieldset className="col-span-full grid gap-2" aria-describedby={`${id}-hint`}>
      <legend className="mb-1 text-sm font-medium">Original amount (optional)</legend>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        What you paid in another currency. It does not change the balance.
      </p>
      <div className="grid items-start gap-4 sm:grid-cols-[1fr_1fr_auto]">
        <Field>
          <FieldLabel htmlFor={`${id}-currency`}>Original currency</FieldLabel>
          <NativeSelect
            id={`${id}-currency`}
            name="originalCurrency"
            // The account's own currency is not offered, so a choice that matches it shows as none.
            value={offered.some((c) => c.code === value.currency) ? value.currency : ''}
            onChange={(event) => change({ currency: event.target.value })}
            {...invalid('currency')}
          >
            <NativeSelectOption value="">None</NativeSelectOption>
            {offered.map((currency) => (
              <NativeSelectOption key={currency.code} value={currency.code}>
                {currency.code} - {currency.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {missing === 'currency' && <FieldError id={`${id}-currency-error`}>{MISSING.currency}</FieldError>}
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-amount`}>Original amount</FieldLabel>
          <Input
            id={`${id}-amount`}
            name="originalAmount"
            inputMode="decimal"
            value={value.amount}
            onChange={(event) => change({ amount: event.target.value })}
            {...invalid('amount')}
          />
          {missing === 'amount' && <FieldError id={`${id}-amount-error`}>{MISSING.amount}</FieldError>}
        </Field>
        {/* The margin is a label and its gap, so the button lines up with the inputs. */}
        <Button
          type="button"
          variant="outline"
          className="sm:mt-8"
          onClick={(event) => void fillFromRate(event.currentTarget.form!)}
        >
          Fill from rate
        </Button>
      </div>
      {/* A live region that is always present, so a screen reader hears the message when it appears. */}
      <p
        aria-live="polite"
        className={cn('text-sm text-muted-foreground empty:sr-only', message?.failed && 'text-destructive')}
      >
        {message?.text}
      </p>
    </fieldset>
  );
}
