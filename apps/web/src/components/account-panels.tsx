import Big from 'big.js';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CreditLimitField, CreditLimitReserve, showsCreditLimit } from '~/components/account-form';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { useAmountsHidden } from '~/components/hide-amounts';
import { Money } from '~/components/money';
import { ConfirmDialog } from '~/components/row-actions';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { ApiError, apiSend } from '~/lib/api-client';
import { CREDIT_LIMIT_INVALID, missingRateMessage, parseCreditLimit, usesCreditLimit } from '~/lib/credit-limit';
import { amountForInput } from '~/lib/format';

import { ACCOUNT_CATEGORIES, ACCOUNT_CATEGORY_LABELS } from '@mt/shared';
import type { AccountDto } from '@mt/shared';

interface PanelProps {
  account: AccountDto;
  onDone: () => void | Promise<void>;
  onCancel: () => void;
}

/** Modal for one account action; closing it (Escape, the X or outside click) cancels. */
function Panel({
  title,
  onCancel,
  anchor,
  children,
}: {
  title: string;
  onCancel: () => void;
  anchor?: 'center' | 'top';
  children: ReactNode;
}) {
  return (
    <FormDialog open onClose={onCancel} title={title} anchor={anchor}>
      {children}
    </FormDialog>
  );
}

/** Runs one API call for a panel and keeps its pending and error state. */
function useSubmit(onDone: PanelProps['onDone'], describe?: (error: ApiError) => string | undefined) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(call: () => Promise<unknown>) {
    setError(null);
    setPending(true);
    try {
      await call();
      await onDone();
    } catch (e) {
      const custom = e instanceof ApiError ? describe?.(e) : undefined;
      setError(custom ?? (e instanceof Error ? e.message : 'Something went wrong. Try again.'));
    } finally {
      setPending(false);
    }
  }
  return { error, setError, pending, submit };
}

/**
 * Edits the account's details; the credit limit is sent only when it changed. The dialog hangs from the top, because
 * the Credit limit field comes and goes with the type.
 */
export function EditAccountPanel({ account, onDone, onCancel }: PanelProps) {
  const id = useId();
  const { error, pending, submit } = useSubmit(onDone, (e) =>
    e.status === 422 ? missingRateMessage(e.message) : undefined,
  );
  const [category, setCategory] = useState(account.category);
  const [limit, setLimit] = useState(() =>
    new Big(account.creditLimit).eq(0) ? '' : amountForInput(account.creditLimit, account.currencyCode),
  );
  const [limitError, setLimitError] = useState<string | null>(null);
  const limitInput = useRef<HTMLInputElement>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const creditLimit = usesCreditLimit(category) ? parseCreditLimit(limit) : undefined;
    if (creditLimit === null) {
      setLimitError(CREDIT_LIMIT_INVALID);
      limitInput.current?.focus();
      return;
    }
    const limitChanged = creditLimit !== undefined && !new Big(creditLimit).eq(account.creditLimit);
    void submit(() =>
      apiSend('PATCH', `/api/accounts/${account.id}`, {
        name: String(data.get('name')),
        category,
        excludeFromStats: data.get('excludeFromStats') === 'on',
        ...(limitChanged ? { creditLimit } : {}),
      }),
    );
  }

  return (
    <Panel onCancel={onCancel} title={`Edit account ${account.name}`} anchor="top">
      <form onSubmit={handleSubmit} className="grid max-w-md gap-4">
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
          <Input id={`${id}-name`} name="name" required maxLength={255} defaultValue={account.name} />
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
        <CreditLimitField
          ref={limitInput}
          id={id}
          category={category}
          currencyCode={account.currencyCode}
          value={limit}
          onValueChange={(value) => {
            setLimit(value);
            setLimitError(null);
          }}
          saved={account.creditLimit}
          error={limitError}
        />
        <div className="flex items-center gap-2">
          <Checkbox id={`${id}-exclude`} name="excludeFromStats" defaultChecked={account.excludeFromStats} />
          <Label htmlFor={`${id}-exclude`}>Exclude from statistics</Label>
        </div>
        <FormError message={error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            Save changes
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </div>
        {!showsCreditLimit(category, account.creditLimit) && <CreditLimitReserve />}
      </form>
    </Panel>
  );
}

/**
 * Sets the balance to a counted value; the difference is recorded as a transaction. While amounts are hidden the
 * "Current balance" sentence is left out; the field still holds the balance, because the user came to edit it.
 */
export function AdjustBalancePanel({ account, onDone, onCancel }: PanelProps) {
  const id = useId();
  const amountsHidden = useAmountsHidden();
  const { error, pending, submit } = useSubmit(onDone, (e) =>
    e.status === 409 ? 'The balance changed in the meantime. Close this panel and try again.' : undefined,
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const balance = String(new FormData(event.currentTarget).get('balance')).trim();
    void submit(() =>
      apiSend('POST', `/api/accounts/${account.id}/adjust-balance`, {
        balance,
        expectedBalance: account.currentBalance,
      }),
    );
  }

  return (
    <Panel onCancel={onCancel} title={`Adjust balance of ${account.name}`}>
      <form onSubmit={handleSubmit} className="grid max-w-md gap-4">
        <p>
          {!amountsHidden && (
            <>
              Current balance: <Money amount={account.currentBalance} currency={account.currencyCode} />.{' '}
            </>
          )}
          The difference is recorded as an income or expense transaction.
        </p>
        <Field>
          <FieldLabel htmlFor={`${id}-balance`}>New balance</FieldLabel>
          <Input
            id={`${id}-balance`}
            name="balance"
            inputMode="decimal"
            required
            defaultValue={account.currentBalance}
          />
        </Field>
        <FormError message={error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            Adjust balance
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/**
 * Asks before deleting an account, in the shared `ConfirmDialog`. An account with transactions cannot be deleted;
 * the error inside the dialog points to archiving instead.
 */
export function DeleteAccountPanel({ account, onDone, onCancel }: PanelProps) {
  const { error, pending, submit } = useSubmit(onDone, (e) =>
    e.status === 409 ? 'This account has transactions, so it cannot be deleted. Archive it instead.' : undefined,
  );

  return (
    <ConfirmDialog
      open
      title={`Delete account ${account.name}?`}
      confirmLabel="Delete account"
      pending={pending}
      error={error}
      onConfirm={() => submit(() => apiSend('DELETE', `/api/accounts/${account.id}`))}
      onCancel={onCancel}
    >
      <p>This deletes the account permanently. It cannot be undone.</p>
    </ConfirmDialog>
  );
}
