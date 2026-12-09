import { Link } from '@tanstack/react-router';
import { useId, useState, type FormEvent } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Field, FieldLabel } from '~/components/ui/field';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { apiSend } from '~/lib/api-client';
import { trackerRefusalMessage } from '~/lib/trackers';

import type { TrackerDto } from '@mt/shared';

interface Props {
  open: boolean;
  onClose: () => void;
  /** The ticked transactions. */
  ids: string[];
  /** The user's trackers; archived ones are not offered. */
  trackers: TrackerDto[];
  /** Called with a sentence that says what was done, once the API has accepted it. */
  onAdded: (message: string) => void | Promise<void>;
}

/** Hand-picks the ticked transactions into one of the trackers; they count whole, whatever their category or day. */
export function AddToTrackerDialog({ open, onClose, ids, trackers, onAdded }: Props) {
  const id = useId();
  const offered = trackers.filter((tracker) => !tracker.archived);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function close() {
    setError(null);
    onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = String(new FormData(event.currentTarget).get('trackerId'));
    setError(null);
    setPending(true);
    try {
      await apiSend('POST', `/api/trackers/${target}/add`, { transactionIds: ids });
      onClose();
      await onAdded(`Added to the tracker "${offered.find((t) => t.id === target)?.name ?? ''}".`);
    } catch (e) {
      setError(trackerRefusalMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <FormDialog open={open} onClose={close} title="Add to tracker">
      {offered.length === 0 ? (
        <div className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            No trackers yet.{' '}
            <Link to="/trackers" className="text-link underline underline-offset-4">
              Create one on Trackers
            </Link>
          </p>
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={close}>
              Close
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={(event) => void submit(event)} className="grid gap-4">
          <Field>
            <FieldLabel htmlFor={`${id}-tracker`}>Tracker</FieldLabel>
            <NativeSelect id={`${id}-tracker`} name="trackerId" defaultValue={offered[0]!.id}>
              {offered.map((tracker) => (
                <NativeSelectOption key={tracker.id} value={tracker.id}>
                  {tracker.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <p className="text-sm text-muted-foreground">
            Added transactions count whole in the tracker, whatever their category or date.
          </p>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              Add to tracker
            </Button>
          </div>
        </form>
      )}
    </FormDialog>
  );
}
