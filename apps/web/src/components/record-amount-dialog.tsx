import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { Skeleton } from '~/components/ui/skeleton';
import { apiGet } from '~/lib/api-client';
import { amountForInput, formatDate } from '~/lib/format';
import { addDays } from '~/lib/upcoming';

import type { OccurrencePageDto, RecurringPaymentDto } from '@mt/shared';

/** The occurrence whose amount is asked for. */
export interface AmountToRecord {
  ruleId: string;
  /** The recurring payment's name. */
  name: string;
  /** The occurrence's day, `YYYY-MM-DD`. */
  day: string;
  /**
   * What the field starts with, in `currency`. Null for a rule in another currency: the dialog then asks the API what
   * the day's amount converts to.
   */
  amount: string | null;
  /** The account's currency, which the amount is entered in. */
  currency: string;
}

/**
 * Whether recording asks for the amount first: it varies, or it is converted from another currency than the account's.
 */
export function asksForAmount(rule: RecurringPaymentDto, accountCurrency: string): boolean {
  return rule.variableAmount || rule.currencyCode !== accountCurrency;
}

/** The target of the dialog for the occurrence of `rule` on `day`, paid from an account in `currency`. */
export function amountToRecord(rule: RecurringPaymentDto, currency: string, day: string): AmountToRecord {
  return {
    ruleId: rule.id,
    name: rule.name,
    day,
    amount: rule.currencyCode === currency ? rule.amount : null,
    currency,
  };
}

/**
 * Asks for the amount to record an occurrence at. It is open while `target` is set. `onRecord` sends the amount: the
 * caller closes the dialog when it was recorded, a thrown error is shown with the form still usable, and a returned
 * message says why nothing was recorded and will not be, so the form cannot be sent again.
 */
export function RecordAmountDialog({
  target,
  onRecord,
  onClose,
  onCloseAutoFocus,
}: {
  target: AmountToRecord | null;
  onRecord: (amount: string) => Promise<string | void>;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  // The last target stays on screen while the dialog fades out.
  const [shown, setShown] = useState(target);
  if (target && target !== shown) setShown(target);
  return (
    <FormDialog
      open={target !== null}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      title={`Record ${shown?.name ?? ''}`}
      description={shown ? `Enter the amount paid for ${formatDate(shown.day)}.` : undefined}
    >
      {shown &&
        (shown.amount === null ? (
          <ConvertedAmountForm key={`${shown.ruleId} ${shown.day}`} target={shown} onRecord={onRecord} />
        ) : (
          <AmountForm key={`${shown.ruleId} ${shown.day}`} initial={shown.amount} target={shown} onRecord={onRecord} />
        ))}
    </FormDialog>
  );
}

interface FormProps {
  target: AmountToRecord;
  onRecord: (amount: string) => Promise<string | void>;
}

/**
 * The form for a rule in another currency, filled with what recording the day without an amount would book. It is asked
 * for as the dialog opens, so it holds for an occurrence that has only just become the next one.
 */
function ConvertedAmountForm({ target, onRecord }: FormProps) {
  const { ruleId, day, currency } = target;
  const [preview, setPreview] = useState<{ amount: string; note?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const unloaded = 'The converted amount could not be loaded. Enter the amount.';
      let loaded;
      try {
        // The newest occurrence before the day after is the one on `day`.
        const path = `/api/recurring/${ruleId}/occurrences?before=${addDays(day, 1)}&limit=1`;
        const { items } = await apiGet<OccurrencePageDto>(path);
        const occurrence = items.find((item) => item.day === day);
        if (occurrence?.expected?.currencyCode === currency) {
          loaded = { amount: occurrence.expected.amount, note: `Converted at the rate of ${formatDate(day)}.` };
        } else if (occurrence?.payment) {
          // Paid since the list was read: there is nothing to preview, and recording says so.
          loaded = { amount: '' };
        } else if (occurrence?.expected) {
          // In another currency than the one the field is in, so it cannot fill it.
          loaded = { amount: '', note: unloaded };
        } else {
          loaded = { amount: '', note: `No exchange rate is stored for ${formatDate(day)}. Enter the amount.` };
        }
      } catch {
        loaded = { amount: '', note: unloaded };
      }
      if (!cancelled) setPreview(loaded);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [ruleId, day, currency]);

  if (!preview) {
    return (
      // The label, the field, the note and the button, so the dialog keeps its size when they arrive.
      <div role="status" aria-busy="true" className="grid gap-4">
        <span className="sr-only">Loading the amount…</span>
        <div className="grid gap-3">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-9 pointer-coarse:h-11" />
          <Skeleton className="h-5 w-56 max-w-full" />
        </div>
        <Skeleton className="h-9 w-36 pointer-coarse:h-11" />
      </div>
    );
  }
  return <AmountForm initial={preview.amount} note={preview.note} focus target={target} onRecord={onRecord} />;
}

function AmountForm({
  target,
  initial,
  note,
  focus = false,
  onRecord,
}: FormProps & {
  /** What the field starts with. */
  initial: string;
  /** Where that amount comes from, shown under the field. */
  note?: string;
  /** Takes focus on mount, for a form that arrives after the dialog opened. */
  focus?: boolean;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nothingToDo, setNothingToDo] = useState(false);

  useEffect(() => {
    if (focus) field.current?.focus();
  }, [focus]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || nothingToDo) return;
    const amount = String(new FormData(event.currentTarget).get('amount') ?? '').trim();
    setPending(true);
    setError(null);
    try {
      const message = await onRecord(amount);
      if (message) {
        setNothingToDo(true);
        setError(message);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="grid gap-4">
      <Field>
        <FieldLabel htmlFor={id}>Amount ({target.currency})</FieldLabel>
        <Input
          id={id}
          ref={field}
          name="amount"
          inputMode="decimal"
          required
          defaultValue={amountForInput(initial, target.currency)}
          aria-describedby={note ? `${id}-note` : undefined}
        />
        {note && <FieldDescription id={`${id}-note`}>{note}</FieldDescription>}
      </Field>
      <FormError message={error} />
      <Button type="submit" className="justify-self-start" disabled={pending || nothingToDo}>
        Record payment
      </Button>
    </form>
  );
}
