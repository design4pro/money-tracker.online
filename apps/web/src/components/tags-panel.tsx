import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { ApiError, apiSend } from '~/lib/api-client';

import type { TagDto } from '@mt/shared';

const DEFAULT_COLOR = '#6b7280';

interface Props {
  tags: TagDto[];
  onChanged: () => void | Promise<void>;
}

/** Adds, renames and deletes tags. Deleting asks for a second click because it removes the tag from transactions. */
export function TagsPanel({ tags, onChanged }: Props) {
  const id = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<TagDto | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // The form is reused for renaming, so focus moves into it when a tag is picked (WCAG 2.4.3).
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
          ? 'A tag with this name already exists.'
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
    const body = { name: String(data.get('name')).trim(), color: String(data.get('color')) };
    void run(
      () => (editing ? apiSend('PATCH', `/api/tags/${editing.id}`, body) : apiSend('POST', '/api/tags', body)),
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
            {editing ? `Rename tag ${editing.name}` : 'Add tag'}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form key={editing?.id ?? 'new'} onSubmit={handleSubmit} className="grid max-w-5xl gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input
                id={`${id}-name`}
                name="name"
                ref={nameField}
                required
                maxLength={100}
                defaultValue={editing?.name ?? ''}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-color`}>Color</FieldLabel>
              <Input
                id={`${id}-color`}
                name="color"
                type="color"
                defaultValue={editing?.color ?? DEFAULT_COLOR}
                className="p-1"
              />
            </Field>
            <div className="flex items-end gap-2">
              <Button type="submit" variant="outline" disabled={pending}>
                {editing ? 'Save tag' : 'Add tag'}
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

      {tags.length === 0 ? (
        <p className="text-muted-foreground">No tags yet.</p>
      ) : (
        <Table aria-label="Tags">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Name</TableHead>
              <TableHead scope="col" className="text-right">
                Transactions
              </TableHead>
              <TableHead scope="col">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tags.map((tag) => (
              <TableRow key={tag.id}>
                <TableCell>
                  <span
                    aria-hidden="true"
                    className="mr-2 inline-block size-3 rounded-full align-middle"
                    style={{ backgroundColor: tag.color }}
                  />
                  {tag.name}
                </TableCell>
                <TableCell className="text-right tabular-nums">{tag.usage}</TableCell>
                <TableCell className="whitespace-nowrap">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Rename tag ${tag.name}`}
                    onClick={() => setEditing(tag)}
                  >
                    Rename
                  </Button>
                  {confirming === tag.id ? (
                    <>
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={pending}
                        aria-label={`Confirm delete tag ${tag.name}`}
                        onClick={() =>
                          run(
                            () => apiSend('DELETE', `/api/tags/${tag.id}`),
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
                      aria-label={`Delete tag ${tag.name}`}
                      onClick={() => setConfirming(tag.id)}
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
