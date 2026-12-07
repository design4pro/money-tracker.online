import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Skeleton } from '~/components/ui/skeleton';
import { useLocalToday } from '~/hooks/use-local-today';
import { apiSend } from '~/lib/api-client';
import { amountForInput } from '~/lib/format';

import type { AccountDto, TransferDto } from '@mt/shared';

/**
 * Moves money between two accounts; the received amount is asked for only when the currencies differ.
 * With `transfer` it edits that transfer: both legs change together.
 */
export function TransferForm({
  accounts,
  transfer,
  onDone,
  onCancel,
  onUnlink,
  bare = false,
}: {
  accounts: AccountDto[];
  /** The transfer to edit; without it the form creates a new one. */
  transfer?: TransferDto;
  onDone: () => void | Promise<void>;
  onCancel: () => void;
  /** Adds "Unlink" beside the buttons of a transfer being edited. */
  onUnlink?: () => void;
  /** Renders only the form, for a host (such as a dialog) that supplies the frame and the title. */
  bare?: boolean;
}) {
  const id = useId();
  const firstField = useRef<HTMLSelectElement>(null);
  // The form appears on demand, so focus moves into it (WCAG 2.4.3).
  useEffect(() => firstField.current?.focus(), []);
  const [fromId, setFromId] = useState(transfer?.fromAccountId ?? accounts[0]?.id ?? '');
  const [toId, setToId] = useState(transfer?.toAccountId ?? accounts[1]?.id ?? '');
  const today = useLocalToday();
  const initialDate = transfer ? transfer.time.slice(0, 10) : (today ?? '');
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
    const date = String(data.get('date'));
    const noteInput = String(data.get('note'));
    const note = noteInput.trim() || null;
    const fields = {
      fromAccountId: fromId,
      toAccountId: toId,
      fromAmount,
      toAmount: crossCurrency ? String(data.get('toAmount')).trim() : fromAmount,
    };
    const time = `${date}T12:00:00.000Z`;
    setError(null);
    setPending(true);
    try {
      if (transfer) {
        // An untouched date or note is left out, so each leg keeps its own: a linked transfer's legs may differ.
        await apiSend('PATCH', `/api/transfers/${transfer.transferId}`, {
          ...fields,
          ...(date !== initialDate && { time }),
          ...(noteInput !== (transfer.note ?? '') && { note }),
        });
      } else {
        await apiSend('POST', '/api/transfers', { ...fields, note, time });
        form.reset();
      }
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
        <Input id={`${id}-date`} name="date" type="date" required defaultValue={initialDate} />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-amount`}>Amount sent{from ? ` (${from.currencyCode})` : ''}</FieldLabel>
        <Input
          id={`${id}-amount`}
          name="fromAmount"
          inputMode="decimal"
          required
          defaultValue={transfer && amountForInput(transfer.fromAmount, transfer.fromCurrencyCode)}
        />
      </Field>
      {crossCurrency && (
        <Field>
          <FieldLabel htmlFor={`${id}-received`}>Amount received{to ? ` (${to.currencyCode})` : ''}</FieldLabel>
          {/* Keyed by the target currency: a new currency starts the field empty, so the amount is entered in it. */}
          <Input
            key={to?.currencyCode}
            id={`${id}-received`}
            name="toAmount"
            inputMode="decimal"
            required
            defaultValue={
              transfer &&
              transfer.fromCurrencyCode !== transfer.toCurrencyCode &&
              to?.currencyCode === transfer.toCurrencyCode
                ? amountForInput(transfer.toAmount, transfer.toCurrencyCode)
                : undefined
            }
          />
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor={`${id}-note`}>Transfer note</FieldLabel>
        <Input id={`${id}-note`} name="note" maxLength={2048} defaultValue={transfer?.note ?? undefined} />
      </Field>
      <div className="grid gap-4 sm:col-span-3">
        <FormError message={error} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending} className="justify-self-start">
            {transfer ? 'Save transfer' : 'Transfer'}
          </Button>
          <Button type="button" variant="outline" onClick={onCancel} className="justify-self-start">
            Cancel
          </Button>
          {onUnlink && (
            <Button type="button" variant="outline" onClick={onUnlink} className="ml-auto">
              Unlink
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
          Transfer between accounts
        </CardTitle>
      </CardHeader>
      <CardContent>{form}</CardContent>
    </Card>
  );
}

/** Label widths of the placeholder fields, in the form's order; the amount received is the fifth when it shows. */
const SKELETON_LABELS = ['w-24', 'w-20', 'w-24', 'w-28', 'w-32', 'w-24'];

/**
 * Stands in for the edit form while the transfer loads, in the same grid, so the dialog keeps its size when the
 * fields arrive. `fields` is 6 when the form will ask for the amount received (the accounts' currencies differ),
 * otherwise 5. Screen readers hear "Loading transfer…".
 */
export function TransferFormSkeleton({ fields = 5 }: { fields?: 5 | 6 }) {
  const labels = fields === 6 ? SKELETON_LABELS : SKELETON_LABELS.filter((_, index) => index !== 4);
  return (
    <div role="status" aria-busy="true" className="grid gap-4 sm:grid-cols-3">
      <span className="sr-only">Loading transfer…</span>
      {labels.map((width, index) => (
        <div key={index} aria-hidden="true" data-slot="skeleton-field" className="grid gap-3">
          {/* A 16px bar on a line as tall as a field label's: 14px text at `leading-snug`. */}
          <div className="flex h-[calc(var(--text-sm)*var(--leading-snug))] items-center">
            <Skeleton className={`h-4 ${width}`} />
          </div>
          <Skeleton className="h-9 w-full pointer-coarse:h-11" />
        </div>
      ))}
      <div aria-hidden="true" className="flex flex-wrap gap-2 sm:col-span-3">
        <Skeleton className="h-9 w-28 pointer-coarse:h-11" />
        <Skeleton className="h-9 w-20 pointer-coarse:h-11" />
        <Skeleton className="ml-auto h-9 w-18 pointer-coarse:h-11" />
      </div>
    </div>
  );
}
