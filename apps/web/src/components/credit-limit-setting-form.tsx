import { useId, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldContent, FieldDescription, FieldLabel } from '~/components/ui/field';
import { Switch } from '~/components/ui/switch';
import { apiSend } from '~/lib/api-client';

interface Props {
  includeCreditLimit: boolean;
  onSaved: () => void | Promise<void>;
}

/** Whether balances, net worth and credit utilization show each account's own funds (the balance less its credit limit). */
export function CreditLimitSettingForm({ includeCreditLimit, onSaved }: Props) {
  const id = useId();
  const [checked, setChecked] = useState(includeCreditLimit);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    setPending(true);
    try {
      await apiSend('PATCH', '/api/settings', { includeCreditLimitInStats: checked });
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
          Credit limits
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form aria-labelledby={`${id}-title`} onSubmit={handleSubmit} className="grid gap-4">
          <Field orientation="horizontal" className="max-w-prose">
            <FieldContent>
              <FieldLabel htmlFor={`${id}-subtract`}>Subtract credit limits from balances</FieldLabel>
              <FieldDescription id={`${id}-description`}>
                Turn this on if you enter a credit card&apos;s balance as the credit you still have. Balances, net worth
                and credit utilization then subtract each account&apos;s credit limit, so they show only your own money.
                Income and expense are not affected.
              </FieldDescription>
            </FieldContent>
            <Switch
              id={`${id}-subtract`}
              checked={checked}
              onCheckedChange={setChecked}
              aria-describedby={`${id}-description`}
            />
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
