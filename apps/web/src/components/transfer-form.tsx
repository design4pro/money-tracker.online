import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { apiSend } from '~/lib/api-client';

import type { AccountDto } from '@mt/shared';

const today = () => new Date().toISOString().slice(0, 10);

/** Moves money between two accounts; the received amount is asked for only when the currencies differ. */
export function TransferForm({
  accounts,
  onDone,
  onCancel,
  bare = false,
}: {
  accounts: AccountDto[];
  onDone: () => void | Promise<void>;
  onCancel: () => void;
  /** Renders only the form, for a host (such as a dialog) that supplies the frame and the title. */
  bare?: boolean;
}) {
  const id = useId();
  const firstField = useRef<HTMLSelectElement>(null);
  // The form appears on demand, so focus moves into it (WCAG 2.4.3).
  useEffect(() => firstField.current?.focus(), []);
  const [fromId, setFromId] = useState(accounts[0]?.id ?? '');
  const [toId, setToId] = useState(accounts[1]?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const from = accounts.find((a) => a.id === fromId);
  const to = accounts.find((a) => a.id === toId);
  const crossCurrency = Boolean(from && to && from.currencyCode !== to.currencyCode);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const fromAmount = String(data.get('fromAmount')).trim();
    setError(null);
    setPending(true);
    try {
      await apiSend('POST', '/api/transfers', {
        fromAccountId: fromId,
        toAccountId: toId,
        fromAmount,
        toAmount: crossCurrency ? String(data.get('toAmount')).trim() : fromAmount,
        time: `${String(data.get('date'))}T12:00:00.000Z`,
        note: String(data.get('note')).trim() || null,
      });
      form.reset();
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  const form = (
    <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-3">
      <Field>
        <FieldLabel htmlFor={`${id}-from`}>From account</FieldLabel>
        <NativeSelect id={`${id}-from`} ref={firstField} value={fromId} onChange={(e) => setFromId(e.target.value)}>
          {accounts.map((account) => (
            <NativeSelectOption key={account.id} value={account.id}>
              {account.name} ({account.currencyCode})
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-to`}>To account</FieldLabel>
        <NativeSelect id={`${id}-to`} value={toId} onChange={(e) => setToId(e.target.value)}>
          {accounts.map((account) => (
            <NativeSelectOption key={account.id} value={account.id}>
              {account.name} ({account.currencyCode})
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-date`}>Transfer date</FieldLabel>
        <Input id={`${id}-date`} name="date" type="date" required defaultValue={today()} />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-amount`}>Amount sent{from ? ` (${from.currencyCode})` : ''}</FieldLabel>
        <Input id={`${id}-amount`} name="fromAmount" inputMode="decimal" required />
      </Field>
      {crossCurrency && (
        <Field>
          <FieldLabel htmlFor={`${id}-received`}>Amount received{to ? ` (${to.currencyCode})` : ''}</FieldLabel>
          <Input id={`${id}-received`} name="toAmount" inputMode="decimal" required />
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor={`${id}-note`}>Transfer note</FieldLabel>
        <Input id={`${id}-note`} name="note" maxLength={2048} />
      </Field>
      <div className="grid gap-4 sm:col-span-3">
        <FormError message={error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={pending} className="justify-self-start">
            Transfer
          </Button>
          <Button type="button" variant="outline" onClick={onCancel} className="justify-self-start">
            Cancel
          </Button>
        </div>
      </div>
    </form>
  );
  if (bare) return form;

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          Transfer between accounts
        </CardTitle>
      </CardHeader>
      <CardContent>{form}</CardContent>
    </Card>
  );
}
