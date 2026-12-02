import { useId, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { authClient } from '~/lib/auth-client';

/** Asks for the account's email. The answer is the same whether or not the address exists. */
export function ForgotPasswordForm() {
  const id = useId();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email'));
    setError(null);
    setPending(true);
    const result = await authClient.requestPasswordReset({ email, redirectTo: `${location.origin}/reset-password` });
    setPending(false);
    if (result.error) setError(result.error.message ?? 'Something went wrong. Try again.');
    else setSent(true);
  }

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Reset your password
        </CardTitle>
        <CardDescription>We will email you a link if an account exists for this address.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor={`${id}-email`}>Email</Label>
            <Input id={`${id}-email`} name="email" type="email" autoComplete="email" required />
          </div>
          <FormError message={error} />
          {sent && (
            <p role="status" className="text-sm text-muted-foreground">
              If an account exists for that address, a reset link is on its way.
            </p>
          )}
          <Button type="submit" disabled={pending}>
            Send reset link
          </Button>
          <a href="/login" className="text-center text-sm underline underline-offset-4">
            Back to sign in
          </a>
        </form>
      </CardContent>
    </Card>
  );
}

/** Sets a new password with the token from the emailed link. */
export function ResetPasswordForm({ token, onDone }: { token: string | undefined; onDone: () => void }) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!token) {
    return (
      <Card className="w-full">
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Reset link is invalid
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p role="alert" className="mb-4 text-sm text-destructive">
            This link is missing its token or has expired.
          </p>
          <a href="/forgot-password" className="text-sm underline underline-offset-4">
            Request a new link
          </a>
        </CardContent>
      </Card>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const newPassword = String(new FormData(event.currentTarget).get('password'));
    setError(null);
    setPending(true);
    const result = await authClient.resetPassword({ newPassword, token: token! });
    setPending(false);
    if (result.error) setError(result.error.message ?? 'Something went wrong. Try again.');
    else onDone();
  }

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Choose a new password
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor={`${id}-password`}>New password</Label>
            <Input
              id={`${id}-password`}
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>
          <FormError message={error} />
          <Button type="submit" disabled={pending}>
            Save new password
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
