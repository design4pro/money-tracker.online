import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { parseAliases } from '~/lib/aliases';
import { ApiError, apiSend } from '~/lib/api-client';

import type { PayeeDto } from '@mt/shared';

interface Props {
  payees: PayeeDto[];
  onChanged: () => void | Promise<void>;
}

/** Adds, edits and deletes payees and their aliases. Deleting asks for a second click because it clears the payee from transactions. */
export function PayeesPanel({ payees, onChanged }: Props) {
  const id = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<PayeeDto | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // The form is reused for editing, so focus moves into it when a payee is picked (WCAG 2.4.3).
  useEffect(() => {
    if (editing) nameField.current?.focus();
  }, [editing]);

  async function run(call: () => Promise<unknown>, after?: () => void) {
    setError(null);
    setPending(true);
    try {
      await call();
      after?.();
      await onChanged();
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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = String(data.get('name')).trim();
    const aliases = parseAliases(String(data.get('aliases')));
    void run(
      async () => {
        if (!editing) return apiSend('POST', '/api/payees', { name, aliases });
        if (name !== editing.name) await apiSend('PATCH', `/api/payees/${editing.id}`, { name });
        await apiSend('PUT', `/api/payees/${editing.id}/aliases`, { aliases });
      },
      () => {
        setEditing(null);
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
          <form key={editing?.id ?? 'new'} onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor={`${id}-name`}>Name</Label>
              <Input
                id={`${id}-name`}
                name="name"
                ref={nameField}
                required
                maxLength={200}
                defaultValue={editing?.name ?? ''}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${id}-aliases`}>Aliases</Label>
              <Input
                id={`${id}-aliases`}
                name="aliases"
                aria-describedby={`${id}-aliases-hint`}
                defaultValue={editing?.aliases.join(', ') ?? ''}
              />
              <p id={`${id}-aliases-hint`} className="text-sm text-muted-foreground">
                Other spellings of the name, separated by commas.
              </p>
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" disabled={pending}>
                {editing ? 'Save payee' : 'Add payee'}
              </Button>
              {editing && (
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
          <FormError message={error} />
        </CardContent>
      </Card>

      {payees.length === 0 ? (
        <p className="text-muted-foreground">No payees yet.</p>
      ) : (
        <Table aria-label="Payees">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Name</TableHead>
              <TableHead scope="col">Aliases</TableHead>
              <TableHead scope="col" className="text-right">
                Transactions
              </TableHead>
              <TableHead scope="col">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {payees.map((payee) => (
              <TableRow key={payee.id}>
                <TableCell>{payee.name}</TableCell>
                <TableCell>{payee.aliases.join(', ')}</TableCell>
                <TableCell className="text-right tabular-nums">{payee.usage}</TableCell>
                <TableCell className="whitespace-nowrap">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Edit payee ${payee.name}`}
                    onClick={() => setEditing(payee)}
                  >
                    Edit
                  </Button>
                  {confirming === payee.id ? (
                    <>
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={pending}
                        aria-label={`Confirm delete payee ${payee.name}`}
                        onClick={() =>
                          run(
                            () => apiSend('DELETE', `/api/payees/${payee.id}`),
                            () => setConfirming(null),
                          )
                        }
                      >
                        Confirm delete
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete payee ${payee.name}`}
                      onClick={() => setConfirming(payee.id)}
                    >
                      Delete
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
