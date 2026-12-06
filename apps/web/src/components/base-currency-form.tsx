import { useId, useState, type FormEvent } from 'react';
import type { CurrencyOption } from '~/components/account-form';
import { changeErrorMessage, useBaseCurrencyChange } from '~/components/base-currency-change';
import { FormError } from '~/components/form-error';
import { ConfirmDialog } from '~/components/row-actions';
import { Alert, AlertDescription } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Progress } from '~/components/ui/progress';
import { ApiError, apiSend } from '~/lib/api-client';

interface Props {
  currencies: CurrencyOption[];
  baseCurrencyCode: string | null;
}

/** What the API answers while budget amounts exist: the number of them the change would clear. */
function lockedBudgetCount(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.code !== 'base_currency_locked_by_budget') return null;
  return (error.body as { count?: number } | undefined)?.count ?? 0;
}

export function BaseCurrencyForm({ currencies, baseCurrencyCode }: Props) {
  const id = useId();
  const { status, finished, start } = useBaseCurrencyChange();
  const [selected, setSelected] = useState(baseCurrencyCode ?? '');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [clearing, setClearing] = useState<{ code: string; count: number } | null>(null);

  async function change(code: string, clearBudgetAmounts: boolean) {
    setError(null);
    setPending(true);
    try {
      await start(code, clearBudgetAmounts);
      setClearing(null);
    } catch (e) {
      const count = lockedBudgetCount(e);
      if (count !== null) {
        setClearing({ code, count });
      } else {
        setClearing(null);
        setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
      }
    } finally {
      setPending(false);
    }
  }

  const running = status?.state === 'running';
  const failed = status?.state === 'failed';
  // A failed change is retried with its own currency; picking another one brings "Save" back.
  const retrying = failed && selected === status.baseCurrencyCode;
  const saved = status?.state === 'done' && finished !== null;
  // Only the start, the end and a failure are announced; the count is printed but never read out as it changes.
  const announcement = running
    ? `Converting accounts to ${status.baseCurrencyCode}.`
    : failed
      ? `Converting accounts to ${status.baseCurrencyCode} stopped at ${status.accountsDone} of ${status.accountsTotal}.`
      : saved
        ? 'Saved.'
        : '';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void change(retrying ? status.baseCurrencyCode : selected, false);
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle id={`${id}-title`} role="heading" aria-level={2} className="text-lg">
          Base currency
        </CardTitle>
        <CardDescription className="max-w-prose">
          Amounts are mirrored in this currency at the exchange rate of the transaction day. After a change, existing
          accounts and transactions are re-expressed in the new currency in the background, one account at a time; their
          own currency amounts never change.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form aria-labelledby={`${id}-title`} onSubmit={handleSubmit} className="grid max-w-md gap-4">
          <Field>
            <FieldLabel htmlFor={`${id}-base`}>Currency</FieldLabel>
            <NativeSelect
              id={`${id}-base`}
              name="baseCurrencyCode"
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
              required
            >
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
          {status && (running || failed) && (
            <div className="grid gap-2">
              {running ? (
                <>
                  <p className="text-sm">
                    Converting accounts to {status.baseCurrencyCode}: {status.accountsDone} of {status.accountsTotal}
                  </p>
                  <Progress
                    value={status.accountsTotal === 0 ? 0 : (status.accountsDone / status.accountsTotal) * 100}
                    aria-label={`Converting accounts to ${status.baseCurrencyCode}`}
                    aria-valuetext={`${status.accountsDone} of ${status.accountsTotal}`}
                  />
                </>
              ) : (
                <Alert variant="destructive">
                  <AlertDescription>
                    Converting accounts to {status.baseCurrencyCode} stopped at {status.accountsDone} of{' '}
                    {status.accountsTotal}. {changeErrorMessage(status.error)}
                  </AlertDescription>
                </Alert>
              )}
              <p className="text-sm text-muted-foreground">Totals may be off until every account is converted.</p>
            </div>
          )}
          <FormError message={error} />
          <p role="status" className={saved ? 'text-sm text-muted-foreground' : 'sr-only'}>
            {announcement}
          </p>
          {saved && finished.skipped > 0 && (
            <Alert variant="warning">
              <AlertDescription>
                {finished.skipped} {finished.skipped === 1 ? 'value' : 'values'} had no exchange rate for their day and
                keep their previous base-currency value.
              </AlertDescription>
            </Alert>
          )}
          <Button type="submit" variant="outline" disabled={pending} className="justify-self-start">
            {retrying ? 'Try again' : 'Save'}
          </Button>
        </form>
        <ConfirmDialog
          open={clearing !== null}
          title="Change base currency?"
          confirmLabel="Change base currency"
          pending={pending}
          onConfirm={() => clearing && void change(clearing.code, true)}
          onCancel={() => setClearing(null)}
        >
          <p>
            Changing the base currency clears all {clearing?.count} budget amounts. Budget lines and their categories
            are kept.
          </p>
        </ConfirmDialog>
      </CardContent>
    </Card>
  );
}
