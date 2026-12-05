import Big from 'big.js';
import { useId, useRef, useState, type FormEvent, type Ref } from 'react';
import { FormError } from '~/components/form-error';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Field, FieldError, FieldLabel, FieldTitle } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { ApiError, apiSend } from '~/lib/api-client';
import {
  CREDIT_LIMIT_HINT,
  CREDIT_LIMIT_INVALID,
  CREDIT_LIMIT_READ_ONLY,
  creditLimitLabel,
  missingRateMessage,
  parseCreditLimit,
  usesCreditLimit,
} from '~/lib/credit-limit';
import { cn } from '~/lib/utils';

import { ACCOUNT_CATEGORIES, ACCOUNT_CATEGORY_LABELS } from '@mt/shared';

export interface CurrencyOption {
  code: string;
  name: string;
}

/** The height of an `Input`, for a line that stands where a field would. */
const CONTROL_HEIGHT = 'h-9 pointer-coarse:h-11';

/** Whether the form shows a Credit limit field: editable on the types that use a limit, read-only for a saved one. */
export function showsCreditLimit(category: string, saved = '0'): boolean {
  return usesCreditLimit(category) || !new Big(saved).eq(0);
}

/**
 * The Credit limit field (`name="creditLimit"`), labelled with the account's currency. On the types that use a limit
 * it is a controlled input, so a typed value survives switching the type away and back. Another type shows a limit
 * it already has as text through `Money` (masked by Hide amounts), with a note, at the same height as the input and
 * its hint; without a limit it shows nothing (see `showsCreditLimit`). A validation error replaces the hint under the
 * input and marks the input invalid.
 */
export function CreditLimitField({
  id,
  category,
  currencyCode,
  value,
  onValueChange,
  saved = '0',
  error,
  ref,
}: {
  id: string;
  category: string;
  currencyCode: string;
  /** What the input holds. */
  value: string;
  onValueChange: (value: string) => void;
  /** The account's saved limit, a decimal string from the API; "0" for none. */
  saved?: string;
  error?: string | null;
  ref?: Ref<HTMLInputElement>;
}) {
  if (!showsCreditLimit(category, saved)) return null;
  const inputId = `${id}-credit-limit`;
  const labelId = `${inputId}-label`;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const label = creditLimitLabel(currencyCode);

  if (!usesCreditLimit(category)) {
    return (
      <Field aria-labelledby={labelId} aria-describedby={hintId}>
        <FieldTitle id={labelId}>{label}</FieldTitle>
        <p className={cn(CONTROL_HEIGHT, 'flex items-center text-base md:text-sm')}>
          <Money amount={saved} currency={currencyCode} exact fit="18rem" />
        </p>
        <p id={hintId} className="text-sm text-muted-foreground">
          {CREDIT_LIMIT_READ_ONLY}
        </p>
      </Field>
    );
  }

  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
      <Input
        ref={ref}
        id={inputId}
        name="creditLimit"
        inputMode="decimal"
        autoComplete="off"
        placeholder="0.00"
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : hintId}
      />
      {error ? (
        <FieldError id={errorId}>{error}</FieldError>
      ) : (
        <p id={hintId} className="text-sm text-muted-foreground">
          {CREDIT_LIMIT_HINT}
        </p>
      )}
    </Field>
  );
}

/**
 * On phones the form sits in a sheet that grows up from the bottom edge, so while the type shows no Credit limit
 * field this invisible stand-in of the same height sits under the buttons. The sheet is then as tall as with the
 * field, and nothing above the field moves when it appears. From 768px the dialog hangs from the top and leaves it out.
 */
export function CreditLimitReserve() {
  return (
    <div aria-hidden="true" className="invisible flex flex-col gap-3 md:hidden">
      <span className="text-sm leading-snug font-medium">Credit limit</span>
      <span className={CONTROL_HEIGHT} />
      <span className="text-sm">{CREDIT_LIMIT_HINT}</span>
    </div>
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
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [limit, setLimit] = useState('');
  const [limitError, setLimitError] = useState<string | null>(null);
  const limitInput = useRef<HTMLInputElement>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const creditLimit = usesCreditLimit(category) ? parseCreditLimit(limit) : undefined;
    if (creditLimit === null) {
      setLimitError(CREDIT_LIMIT_INVALID);
      limitInput.current?.focus();
      return;
    }
    setError(null);
    setPending(true);
    try {
      await apiSend('POST', '/api/accounts', {
        name: String(data.get('name')),
        category,
        currencyCode,
        initialBalance: String(data.get('initialBalance')).trim() || '0',
        ...(creditLimit === undefined ? {} : { creditLimit }),
      });
      form.reset();
      setCategory('general');
      setCurrencyCode('USD');
      setLimit('');
      await onCreated();
    } catch (e) {
      const plain = e instanceof ApiError ? missingRateMessage(e.message) : undefined;
      setError(plain ?? (e instanceof Error ? e.message : 'Something went wrong. Try again.'));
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
        <NativeSelect
          id={`${id}-currency`}
          name="currencyCode"
          value={currencyCode}
          onChange={(event) => setCurrencyCode(event.target.value)}
          required
        >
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
      <CreditLimitField
        ref={limitInput}
        id={id}
        category={category}
        currencyCode={currencyCode}
        value={limit}
        onValueChange={(value) => {
          setLimit(value);
          setLimitError(null);
        }}
        error={limitError}
      />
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
      {!showsCreditLimit(category) && <CreditLimitReserve />}
    </form>
  );
}
