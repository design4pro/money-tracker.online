import { useId, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Refusal } from '~/components/refusal';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { ApiError, apiSend } from '~/lib/api-client';

interface Props {
  /** The address the user must repeat to confirm. */
  email: string;
  /** Called after the account is gone; the session no longer exists. */
  onDeleted: () => void | Promise<void>;
  /** Why deleting is refused for this account (a demo); the form then shows disabled with the reason. */
  refusal?: string;
}

/** Permanently deletes the account and all its data after the user repeats their email address. */
export function DeleteUserForm({ email, onDeleted, refusal }: Props) {
  const id = useId();
  const [confirmEmail, setConfirmEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      await apiSend('POST', '/api/account/delete', { confirmEmail });
      await onDeleted();
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === 'email_mismatch'
          ? 'That is not the email address of this account.'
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
          Delete account
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="grid gap-4">
          <p className="max-w-prose text-sm text-muted-foreground">
            This permanently deletes your account and all its data. Download the full backup first: it cannot be undone.
          </p>
          <Field className="max-w-md">
            <FieldLabel htmlFor={`${id}-email`}>{`Type ${email} to confirm`}</FieldLabel>
            <Input
              id={`${id}-email`}
              type="email"
              autoComplete="off"
              required
              disabled={Boolean(refusal)}
              aria-describedby={refusal ? `${id}-refusal` : undefined}
              value={confirmEmail}
              onChange={(event) => setConfirmEmail(event.target.value)}
            />
          </Field>
          {refusal && <Refusal id={`${id}-refusal`}>{refusal}</Refusal>}
          <FormError message={error} />
          <div>
            <Button
              type="submit"
              variant="destructive"
              disabled={pending || confirmEmail.trim() === '' || Boolean(refusal)}
              aria-describedby={refusal ? `${id}-refusal` : undefined}
            >
              Delete my account and data
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
