import { useId, useState, type FormEvent } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { formatDate } from '~/lib/format';

/** The occurrence whose amount is asked for. */
export interface AmountToRecord {
  /** The recurring payment's name. */
  name: string;
  /** The occurrence's day, `YYYY-MM-DD`. */
  day: string;
  /** What the field starts with, in `currency`. */
  amount: string;
  /** The account's currency, which the amount is entered in. */
  currency: string;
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
      {shown && <AmountForm key={shown.day} target={shown} onRecord={onRecord} />}
    </FormDialog>
  );
}

function AmountForm({
  target,
  onRecord,
}: {
  target: AmountToRecord;
  onRecord: (amount: string) => Promise<string | void>;
}) {
  const id = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nothingToDo, setNothingToDo] = useState(false);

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
        <Input id={id} name="amount" inputMode="decimal" required defaultValue={target.amount} />
      </Field>
      <FormError message={error} />
      <Button type="submit" className="justify-self-start" disabled={pending || nothingToDo}>
        Record payment
      </Button>
    </form>
  );
}
