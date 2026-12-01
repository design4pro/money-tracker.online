import { useId, useState, type FormEvent } from 'react';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { authClient } from '~/lib/auth-client';

type Mode = 'sign-in' | 'sign-up';

/** Email + password form; the same form creates an account in `sign-up` mode. */
export function LoginForm({ onSuccess }: { onSuccess: () => void | Promise<void> }) {
  const id = useId();
  const [mode, setMode] = useState<Mode>('sign-in');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email'));
    const password = String(form.get('password'));
    setError(null);
    setPending(true);
    const result =
      mode === 'sign-in'
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: String(form.get('name')) });
    setPending(false);
    if (result.error) {
      setError(result.error.message ?? 'Something went wrong. Try again.');
      return;
    }
    await onSuccess();
  }

  const isSignUp = mode === 'sign-up';

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle>{isSignUp ? 'Create account' : 'Sign in'}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="grid gap-4">
          {isSignUp && (
            <div className="grid gap-2">
              <Label htmlFor={`${id}-name`}>Name</Label>
              <Input id={`${id}-name`} name="name" autoComplete="name" required />
            </div>
          )}
          <div className="grid gap-2">
            <Label htmlFor={`${id}-email`}>Email</Label>
            <Input id={`${id}-email`} name="email" type="email" autoComplete="email" required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-password`}>Password</Label>
            <Input
              id={`${id}-password`}
              name="password"
              type="password"
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              minLength={8}
              required
            />
          </div>
          {/* role=alert announces the failure to screen readers without moving focus. */}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={pending}>
            {isSignUp ? 'Create account' : 'Sign in'}
          </Button>
          <Button type="button" variant="link" onClick={() => setMode(isSignUp ? 'sign-in' : 'sign-up')}>
            {isSignUp ? 'Already have an account? Sign in' : 'No account yet? Create one'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
