import { useId, useState, type FormEvent } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { apiSend } from '~/lib/api-client';
import { groupRefusalMessage } from '~/lib/transaction-groups';

import type { TransactionGroupDto } from '@mt/shared';

/** The value of the "Group" choice that makes a new group. */
const NEW_GROUP = '';

interface Props {
  open: boolean;
  onClose: () => void;
  /** The transactions to add; the API adds the other leg of a transfer with them. */
  ids: string[];
  groups: TransactionGroupDto[];
  /** Called with a sentence that says what was done, once the API has accepted it. */
  onAdded: (message: string) => void | Promise<void>;
}

/** Puts transactions into a new group (name, note) or into one of the existing groups. */
export function AddToGroupDialog({ open, onClose, ids, groups, onAdded }: Props) {
  const id = useId();
  const [target, setTarget] = useState(NEW_GROUP);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function close() {
    setError(null);
    onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError(null);
    setPending(true);
    try {
      if (target === NEW_GROUP) {
        const name = String(data.get('name')).trim();
        const note = String(data.get('note')).trim();
        await apiSend('POST', '/api/transaction-groups', {
          name,
          transactionIds: ids,
          ...(note === '' ? {} : { note }),
        });
        onClose();
        await onAdded(`Added to the new group "${name}".`);
      } else {
        await apiSend('POST', `/api/transaction-groups/${target}/add`, { transactionIds: ids });
        onClose();
        await onAdded(`Added to the group "${groups.find((g) => g.id === target)?.name ?? ''}".`);
      }
    } catch (e) {
      setError(groupRefusalMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <FormDialog open={open} onClose={close} title="Add to group">
      <form onSubmit={(event) => void submit(event)} className="grid gap-4">
        <Field>
          <FieldLabel htmlFor={`${id}-group`}>Group</FieldLabel>
          <NativeSelect id={`${id}-group`} value={target} onChange={(event) => setTarget(event.target.value)}>
            <NativeSelectOption value={NEW_GROUP}>New group</NativeSelectOption>
            {groups.map((group) => (
              <NativeSelectOption key={group.id} value={group.id}>
                {group.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        {target === NEW_GROUP && (
          <>
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input id={`${id}-name`} name="name" required maxLength={100} />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-note`}>Note</FieldLabel>
              <Input id={`${id}-note`} name="note" maxLength={500} />
            </Field>
          </>
        )}
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            Add to group
          </Button>
        </div>
      </form>
    </FormDialog>
  );
}
