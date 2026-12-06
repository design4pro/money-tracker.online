import { useId, useState, type FormEvent } from 'react';
import type { CurrencyOption } from '~/components/account-form';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { Checkbox } from '~/components/ui/checkbox';
import { apiSend } from '~/lib/api-client';

interface Props {
  currencies: CurrencyOption[];
  selected: string[];
  onSaved: () => void | Promise<void>;
}

/** Chooses the currencies offered in forms; leaving all unchecked offers every currency. */
export function UserCurrenciesForm({ currencies, selected, onSaved }: Props) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const codes = new FormData(event.currentTarget).getAll('code').map(String);
    setError(null);
    setSaved(false);
    setPending(true);
    try {
      await apiSend('PUT', '/api/settings/currencies', { codes });
      await onSaved();
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle id={`${id}-title`} role="heading" aria-level={2} className="text-lg">
          My currencies
        </CardTitle>
        <CardDescription className="max-w-prose">
          Only these currencies (plus the base currency and the ones your accounts already use) are offered when you add
          an account. Choose none to see every currency.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form aria-labelledby={`${id}-title`} onSubmit={handleSubmit} className="grid gap-4">
          <fieldset className="grid max-w-5xl grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2">
            <legend className="sr-only">Currencies I use</legend>
            {currencies.map((currency) => (
              <label key={currency.code} className="flex items-center gap-2 text-sm">
                <Checkbox
                  name="code"
                  value={currency.code}
                  defaultChecked={selected.includes(currency.code)}
                  id={`${id}-${currency.code}`}
                />
                {currency.code} - {currency.name}
              </label>
            ))}
          </fieldset>
          <FormError message={error} />
          {saved && (
            <p role="status" className="text-sm text-muted-foreground">
              Currencies saved.
            </p>
          )}
          <Button type="submit" variant="outline" disabled={pending} className="justify-self-start">
            Save currencies
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
