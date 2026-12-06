import { useId, useState, type FormEvent } from 'react';
import type { CurrencyOption } from '~/components/account-form';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { apiSend } from '~/lib/api-client';

interface Props {
  currencies: CurrencyOption[];
  baseCurrencyCode: string | null;
  onSaved: () => void | Promise<void>;
}

export function BaseCurrencyForm({ currencies, baseCurrencyCode, onSaved }: Props) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError(null);
    setSaved(false);
    setPending(true);
    try {
      await apiSend('PUT', '/api/settings', { baseCurrencyCode: String(data.get('baseCurrencyCode')) });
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
          Base currency
        </CardTitle>
        <CardDescription className="max-w-prose">
          Amounts are mirrored in this currency at the exchange rate of the transaction day. After a change, existing
          accounts and transactions are re-expressed in the new currency in the background; their own currency amounts
          never change.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form aria-labelledby={`${id}-title`} onSubmit={handleSubmit} className="grid max-w-md gap-4">
          <Field>
            <FieldLabel htmlFor={`${id}-base`}>Currency</FieldLabel>
            <NativeSelect id={`${id}-base`} name="baseCurrencyCode" defaultValue={baseCurrencyCode ?? ''} required>
              <NativeSelectOption value="" disabled>
                Choose a currency
              </NativeSelectOption>
              {currencies.map((currency) => (
                <NativeSelectOption key={currency.code} value={currency.code}>
                  {currency.code} - {currency.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <FormError message={error} />
          {/* role=status announces the confirmation politely. */}
          {saved && (
            <p role="status" className="text-sm text-muted-foreground">
              Saved.
            </p>
          )}
          <Button type="submit" variant="outline" disabled={pending} className="justify-self-start">
            Save
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
