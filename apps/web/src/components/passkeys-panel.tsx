import { Pencil, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { LocalDateTime } from '~/components/local-date-time';
import { Refusal } from '~/components/refusal';
import { ConfirmDialog, RowActions } from '~/components/row-actions';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { authClient } from '~/lib/auth-client';
import { deviceName } from '~/lib/device-name';
import { isPasskeyCancel, passkeyErrorCode } from '~/lib/passkey';

import { PASSKEY_NAME_MAX_LENGTH, type PasskeyDto } from '@mt/shared';

interface Props {
  passkeys: PasskeyDto[];
  /** Reloads the list after a change. */
  onChanged: () => void | Promise<void>;
  /** Signs the user out and brings them back here after they sign in. */
  onSignInAgain: () => void | Promise<void>;
  /** Why adding is refused for this account (a demo); the button then shows disabled with the reason. */
  refusal?: string;
}

const nameOf = (passkey: PasskeyDto) => passkey.name || 'Passkey';

const ADD_FAILED = 'The passkey could not be added. Try again.';

/** Lists the user's passkeys and adds, renames and removes them. */
export function PasskeysPanel({ passkeys, onChanged, onSignInAgain, refusal }: Props) {
  const id = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<PasskeyDto | null>(null);
  const [removing, setRemoving] = useState<PasskeyDto | null>(null);
  const [stale, setStale] = useState(false);

  async function add() {
    setError(null);
    setPending(true);
    try {
      const failure = (await authClient.passkey.addPasskey({ name: deviceName(navigator.userAgent) }))?.error;
      if (!failure) await onChanged();
      else if (passkeyErrorCode(failure) === 'SESSION_NOT_FRESH') setStale(true);
      else if (passkeyErrorCode(failure) === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED')
        setError('This device already has a passkey for your account.');
      else if (!isPasskeyCancel(failure)) setError(ADD_FAILED);
    } catch {
      setError(ADD_FAILED);
    } finally {
      setPending(false);
    }
  }

  /** A change made from a dialog: it closes on success and keeps the failure inside itself. */
  async function change(call: () => Promise<{ error: unknown }>, failed: string, close: () => void) {
    setDialogError(null);
    setPending(true);
    try {
      if ((await call()).error) {
        setDialogError(failed);
        return;
      }
      close();
      await onChanged();
    } catch {
      setDialogError(failed);
    } finally {
      setPending(false);
    }
  }

  function rename(event: FormEvent<HTMLFormElement>, passkey: PasskeyDto) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name')).trim();
    if (!name) {
      setDialogError('Enter a name for the passkey.');
      return;
    }
    void change(
      () => authClient.passkey.updatePasskey({ id: passkey.id, name }),
      'The passkey could not be renamed. Try again.',
      () => setRenaming(null),
    );
  }

  const closeDialog = () => {
    setRenaming(null);
    setRemoving(null);
    setDialogError(null);
  };

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          Passkeys
        </CardTitle>
        <CardDescription className="max-w-prose">
          Sign in with your device's fingerprint, face or PIN instead of typing a password.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {passkeys.length === 0 ? (
          <p className="text-sm text-muted-foreground">No passkeys yet.</p>
        ) : (
          <ul aria-label="Passkeys" className="divide-y">
            {passkeys.map((passkey) => (
              <li key={passkey.id} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <div className="grid min-w-0 gap-1">
                  <span className="font-medium wrap-anywhere">{nameOf(passkey)}</span>
                  <span className="text-caption text-muted-foreground">
                    Added <LocalDateTime value={passkey.createdAt} />
                  </span>
                </div>
                <RowActions
                  name={`passkey ${nameOf(passkey)}`}
                  primary={{ label: 'Rename', icon: Pencil, onSelect: () => setRenaming(passkey) }}
                  items={[{ label: 'Remove', icon: Trash2, destructive: true, onSelect: () => setRemoving(passkey) }]}
                />
              </li>
            ))}
          </ul>
        )}
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={pending || Boolean(refusal)}
            aria-describedby={refusal ? `${id}-refusal` : undefined}
            onClick={add}
          >
            Add passkey
          </Button>
        </div>
        {refusal && <Refusal id={`${id}-refusal`}>{refusal}</Refusal>}
        <FormError message={error} />
      </CardContent>

      <FormDialog open={renaming !== null} onClose={closeDialog} title="Rename passkey">
        {renaming && (
          <form onSubmit={(event) => rename(event, renaming)} className="grid gap-4">
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input
                id={`${id}-name`}
                name="name"
                required
                maxLength={PASSKEY_NAME_MAX_LENGTH}
                defaultValue={nameOf(renaming)}
              />
            </Field>
            <FormError message={dialogError} />
            <div className="flex flex-col gap-2 sm:flex-row-reverse">
              <Button type="submit" disabled={pending}>
                Save name
              </Button>
              <Button type="button" variant="outline" onClick={closeDialog}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </FormDialog>

      <ConfirmDialog
        open={removing !== null}
        title={removing ? `Remove passkey ${nameOf(removing)}?` : ''}
        confirmLabel="Remove passkey"
        pending={pending}
        error={dialogError}
        onCancel={closeDialog}
        onConfirm={() =>
          removing &&
          void change(
            () => authClient.passkey.deletePasskey({ id: removing.id }),
            'The passkey could not be removed. Try again.',
            () => setRemoving(null),
          )
        }
      >
        <p>You will no longer be able to sign in with it.</p>
        <p>Also delete it from your device or password manager, which keeps its copy.</p>
      </ConfirmDialog>

      <FormDialog
        open={stale}
        onClose={() => setStale(false)}
        title="Sign in again to add a passkey"
        description="Adding a passkey needs a sign-in from the last 24 hours. Sign in again and you will come back to this page."
      >
        <div className="mt-2 flex flex-col gap-2 sm:flex-row-reverse">
          <Button type="button" onClick={() => void onSignInAgain()}>
            Sign in again
          </Button>
          <Button type="button" variant="outline" onClick={() => setStale(false)}>
            Cancel
          </Button>
        </div>
      </FormDialog>
    </Card>
  );
}
