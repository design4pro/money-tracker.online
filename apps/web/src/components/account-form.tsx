import { useId, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Select } from '~/components/ui/select';
import { apiSend } from '~/lib/api-client';

export interface CurrencyOption {
  code: string;
  name: string;
}

export function AccountForm({
  currencies,
  onCreated,
}: {
  currencies: CurrencyOption[];
  onCreated: () => void | Promise<void>;
}) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError(null);
    setPending(true);
    try {
      await apiSend('POST', '/api/accounts', {
        name: String(data.get('name')),
        currencyCode: String(data.get('currencyCode')),
        initialBalance: String(data.get('initialBalance')).trim() || '0',
      });
      form.reset();
      await onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          Add account
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-3">
          <div className="grid gap-2">
            <Label htmlFor={`${id}-name`}>Name</Label>
            <Input id={`${id}-name`} name="name" required maxLength={255} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-currency`}>Currency</Label>
            <Select id={`${id}-currency`} name="currencyCode" defaultValue="USD" required>
              {currencies.map((currency) => (
                <option key={currency.code} value={currency.code}>
                  {currency.code} - {currency.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-balance`}>Opening balance</Label>
            <Input id={`${id}-balance`} name="initialBalance" inputMode="decimal" placeholder="0.00" />
          </div>
          <div className="grid gap-4 sm:col-span-3">
            <FormError message={error} />
            <Button type="submit" disabled={pending} className="justify-self-start">
              Add account
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
