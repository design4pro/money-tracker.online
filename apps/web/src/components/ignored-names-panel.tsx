import { X } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { ConfirmDialog } from '~/components/row-actions';
import { StatusLine } from '~/components/status-line';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { ApiError, apiSend } from '~/lib/api-client';

import type { IgnoredPayeeNameDto, PayeeDto } from '@mt/shared';

interface Props {
  names: IgnoredPayeeNameDto[];
  onChanged: () => void | Promise<void>;
}

/** A name that stands for a payee, which is deleted if the name is ignored. */
interface Conflict {
  name: string;
  payee: Pick<PayeeDto, 'id' | 'name'>;
}

const message = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong. Try again.');

/** The names CSV import never turns into a payee. */
export function IgnoredNamesPanel({ names, onChanged }: Props) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const [name, setName] = useState('');
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [outcome, setOutcome] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function add(added: string, force: boolean) {
    setError(null);
    setOutcome('');
    setPending(true);
    try {
      const entry = await apiSend<IgnoredPayeeNameDto>('POST', '/api/payees/ignored-names', { name: added, force });
      await onChanged();
      setName('');
      setConflict(null);
      setOutcome(names.some((n) => n.id === entry.id) ? `${entry.name} is already ignored.` : `Ignored ${entry.name}.`);
    } catch (e) {
      if (!force && e instanceof ApiError && e.status === 409) {
        // The dialog gives focus back to what has it when it opens.
        field.current?.focus();
        setConflict({ name: added, payee: e.body as Conflict['payee'] });
      } else {
        setError(message(e));
      }
    } finally {
      setPending(false);
    }
  }

  async function remove(entry: IgnoredPayeeNameDto) {
    setError(null);
    setOutcome('');
    setPending(true);
    try {
      await apiSend('DELETE', `/api/payees/ignored-names/${entry.id}`);
      await onChanged();
      setOutcome(`Removed ${entry.name}.`);
      // The button that had focus is gone with its name.
      status.current?.focus();
    } catch (e) {
      setError(message(e));
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !name.trim()) return;
    // The submit button is disabled while the name is saved, which would drop its focus.
    field.current?.focus();
    void add(name.trim(), false);
  }

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          Ignored names
        </CardTitle>
        <CardDescription className="max-w-prose">
          CSV import never creates a payee with one of these names. You can still add such a payee yourself.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <form onSubmit={handleSubmit} className="flex max-w-xl items-end gap-2">
          <Field>
            <FieldLabel htmlFor={`${id}-name`}>Name to ignore</FieldLabel>
            <Input
              id={`${id}-name`}
              ref={field}
              required
              maxLength={200}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Button type="submit" variant="outline" disabled={pending}>
            Add name
          </Button>
        </form>
        <FormError message={conflict ? null : error} />
        <StatusLine ref={status}>{outcome}</StatusLine>
        {names.length === 0 ? (
          <p className="text-muted-foreground">No ignored names.</p>
        ) : (
          <ul aria-label="Ignored names" className="max-w-xl divide-y">
            {names.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-2 py-1">
                <span className="min-w-0 wrap-anywhere">{entry.name}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ignored name ${entry.name}`}
                  title="Remove"
                  onClick={() => {
                    if (!pending) void remove(entry);
                  }}
                >
                  <X aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <ConfirmDialog
        open={conflict !== null}
        title={`Delete payee ${conflict?.payee.name ?? ''}?`}
        confirmLabel="Delete payee"
        pending={pending}
        error={conflict ? error : null}
        onCancel={() => {
          setConflict(null);
          setError(null);
        }}
        onConfirm={() => {
          if (conflict) void add(conflict.name, true);
        }}
      >
        <p>
          “{conflict?.name}” is a name of this payee. Ignoring it deletes the payee. Its transactions keep their amounts
          and lose the payee.
        </p>
      </ConfirmDialog>
    </Card>
  );
}
