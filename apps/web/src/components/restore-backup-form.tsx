import { useId, useRef, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Refusal } from '~/components/refusal';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { ApiError, apiSend } from '~/lib/api-client';

const ERRORS: Record<string, string> = {
  account_not_empty: 'Restoring works only in an account without accounts and transactions.',
  restore_conflict: 'This backup was made in an account that still exists. Delete that account first.',
  invalid_backup: 'This file is not a valid backup.',
};

/** Reads a file as text with FileReader, which every browser (and jsdom) implements. */
const readText = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsText(file);
  });

/** Restores a backup file into an empty account, for example after signing up again. */
export function RestoreBackupForm({
  onRestored,
  refusal,
}: {
  onRestored: () => void | Promise<void>;
  /** Why restoring is refused for this account (a demo); the form then shows disabled with the reason. */
  refusal?: string;
}) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = input.current?.files?.[0];
    if (!file) {
      setError('Choose a backup file first.');
      return;
    }
    setError(null);
    setDone(false);
    setPending(true);
    try {
      await apiSend('POST', '/api/import/backup', JSON.parse(await readText(file)));
      setDone(true);
      await onRestored();
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? ERRORS.invalid_backup!
          : e instanceof ApiError && e.code && ERRORS[e.code]
            ? ERRORS[e.code]!
            : e instanceof Error
              ? e.message
              : 'Something went wrong. Try again.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          Restore from backup
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="grid gap-4">
          <p className="max-w-prose text-sm text-muted-foreground">
            Loads a full backup (JSON) into this account. It works only while the account has no accounts and no
            transactions, and it replaces the default categories with the ones in the file.
          </p>
          <Field className="max-w-md">
            <FieldLabel htmlFor={`${id}-file`}>Backup file</FieldLabel>
            <Input
              id={`${id}-file`}
              ref={input}
              type="file"
              accept="application/json,.json"
              disabled={Boolean(refusal)}
              aria-describedby={refusal ? `${id}-refusal` : undefined}
            />
          </Field>
          {refusal && <Refusal id={`${id}-refusal`}>{refusal}</Refusal>}
          <FormError message={error} />
          {done && (
            <p role="status" className="text-sm">
              Backup restored.
            </p>
          )}
          <div>
            <Button
              type="submit"
              variant="outline"
              disabled={pending || Boolean(refusal)}
              aria-describedby={refusal ? `${id}-refusal` : undefined}
            >
              Restore backup
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
