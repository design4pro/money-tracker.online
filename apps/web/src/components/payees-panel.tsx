import { Ban, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { ConfirmDialog, RowActions } from '~/components/row-actions';
import { StatusLine } from '~/components/status-line';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { parseAliases } from '~/lib/aliases';
import { ApiError, apiSend } from '~/lib/api-client';
import { formatCount } from '~/lib/format';
import { namesToIgnore } from '~/lib/ignored-names';

import type { PayeeDto } from '@mt/shared';

interface Props {
  payees: PayeeDto[];
  onChanged: () => void | Promise<void>;
}

/**
 * Adds, edits and deletes payees and their aliases. Deleting, with or without ignoring the payee's names, asks in a
 * dialog first because it clears the payee from transactions.
 */
export function PayeesPanel({ payees, onChanged }: Props) {
  const id = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  // Looked up on each render, so a payee deleted from elsewhere on the page leaves the form.
  const editing = payees.find((payee) => payee.id === editingId) ?? null;
  const [confirming, setConfirming] = useState<{ payee: PayeeDto; ignore: boolean } | null>(null);
  const [outcome, setOutcome] = useState('');
  const status = useRef<HTMLParagraphElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // The form is reused for editing, so focus moves into it when a payee is picked (WCAG 2.4.3).
  useEffect(() => {
    if (editingId) nameField.current?.focus();
  }, [editingId]);

  async function run(call: () => Promise<unknown>, after?: () => void) {
    setError(null);
    setPending(true);
    try {
      await call();
      await onChanged();
      after?.();
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? 'A payee with this name, or one of these aliases, already exists.'
          : e instanceof Error
            ? e.message
            : 'Something went wrong. Try again.',
      );
    } finally {
      setPending(false);
    }
  }

  function confirmDelete(payee: PayeeDto, ignore: boolean) {
    setOutcome('');
    void run(
      () =>
        ignore
          ? apiSend('POST', `/api/payees/${payee.id}/delete-and-ignore`)
          : apiSend('DELETE', `/api/payees/${payee.id}`),
      () => {
        setConfirming(null);
        setOutcome(`Deleted ${payee.name}.`);
      },
    );
  }

  function askToDelete(payee: PayeeDto, ignore: boolean) {
    setError(null);
    setConfirming({ payee, ignore });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = String(data.get('name')).trim();
    const aliases = parseAliases(String(data.get('aliases')));
    setOutcome('');
    void run(
      async () => {
        if (!editing) return apiSend('POST', '/api/payees', { name, aliases });
        if (name !== editing.name) await apiSend('PATCH', `/api/payees/${editing.id}`, { name });
        await apiSend('PUT', `/api/payees/${editing.id}/aliases`, { aliases });
      },
      () => {
        setEditingId(null);
        form.reset();
      },
    );
  }

  return (
    <>
      <Card className="mb-6">
        <CardHeader>
          <CardTitle role="heading" aria-level={2} className="text-lg">
            {editing ? `Edit payee ${editing.name}` : 'Add payee'}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form key={editing?.id ?? 'new'} onSubmit={handleSubmit} className="grid max-w-5xl gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input
                id={`${id}-name`}
                name="name"
                ref={nameField}
                required
                maxLength={200}
                defaultValue={editing?.name ?? ''}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-aliases`}>Aliases</FieldLabel>
              <Input
                id={`${id}-aliases`}
                name="aliases"
                aria-describedby={`${id}-aliases-hint`}
                defaultValue={editing?.aliases.join(', ') ?? ''}
              />
              <p id={`${id}-aliases-hint`} className="text-sm text-muted-foreground">
                Other spellings of the name, separated by commas.
              </p>
            </Field>
            <div className="flex items-end gap-2">
              <Button type="submit" variant="outline" disabled={pending}>
                {editing ? 'Save payee' : 'Add payee'}
              </Button>
              {editing && (
                <Button type="button" variant="outline" onClick={() => setEditingId(null)}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
          <FormError message={error} />
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirming !== null}
        title={
          confirming?.ignore
            ? `Delete and ignore ${confirming.payee.name}?`
            : `Delete payee ${confirming?.payee.name ?? ''}?`
        }
        confirmLabel={confirming?.ignore ? 'Delete and ignore' : 'Delete payee'}
        pending={pending}
        error={confirming ? error : null}
        fallbackFocus={status}
        onCancel={() => {
          setConfirming(null);
          setError(null);
        }}
        onConfirm={() => {
          if (confirming) confirmDelete(confirming.payee, confirming.ignore);
        }}
      >
        <p>Its transactions keep their amounts and lose the payee.</p>
        {confirming?.ignore && (
          <>
            <p>CSV import will never create a payee with these names:</p>
            <ul aria-label="Names to ignore" className="list-disc pl-5 text-foreground wrap-anywhere">
              {namesToIgnore(confirming.payee).map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </>
        )}
      </ConfirmDialog>

      <StatusLine ref={status} className="not-empty:mb-3">
        {outcome}
      </StatusLine>

      {payees.length === 0 ? (
        <p className="text-muted-foreground">No payees yet.</p>
      ) : (
        <Table aria-label="Payees" className="table-fixed">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead scope="col">Name</TableHead>
              <TableHead scope="col" className="max-sm:hidden">
                Aliases
              </TableHead>
              <TableHead scope="col" className="w-28 text-right">
                Transactions
              </TableHead>
              <TableHead scope="col" className="w-22">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {payees.map((payee) => (
              <TableRow key={payee.id}>
                <TableCell className="truncate font-medium" title={payee.name}>
                  {payee.name}
                  {/* Below 640px the aliases move under the name. */}
                  {payee.aliases.length > 0 && (
                    <span className="block truncate text-caption font-normal text-muted-foreground sm:hidden">
                      {payee.aliases.join(', ')}
                    </span>
                  )}
                </TableCell>
                <TableCell className="truncate text-muted-foreground max-sm:hidden" title={payee.aliases.join(', ')}>
                  {payee.aliases.join(', ')}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatCount(payee.usage)}</TableCell>
                <TableCell className="py-1">
                  <RowActions
                    name={`payee ${payee.name}`}
                    primary={{ label: 'Edit', icon: Pencil, onSelect: () => setEditingId(payee.id) }}
                    items={[
                      {
                        label: 'Delete',
                        icon: Trash2,
                        destructive: true,
                        onSelect: () => askToDelete(payee, false),
                      },
                      {
                        label: 'Delete and ignore',
                        icon: Ban,
                        destructive: true,
                        onSelect: () => askToDelete(payee, true),
                      },
                    ]}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
