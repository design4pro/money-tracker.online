import { useId, useState, type FormEvent } from 'react';
import type { CurrencyOption } from '~/components/account-form';
import { FormError } from '~/components/form-error';
import { ConfirmDialog } from '~/components/row-actions';
import { useBaseCurrencyChange } from '~/components/prototype/base-currency-change';
import { Alert, AlertDescription } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Progress } from '~/components/ui/progress';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { ApiError, apiSend } from '~/lib/api-client';

interface Props {
  currencies: CurrencyOption[];
  baseCurrencyCode: string | null;
  onSaved: () => void | Promise<void>;
}

interface ChangeResult {
  skipped: number;
}

/** What the API answers while budget amounts exist: the number of them the change would clear. */
function lockedBudgetCount(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.code !== 'base_currency_locked_by_budget') return null;
  return (error.body as { count?: number } | undefined)?.count ?? 0;
}

export function BaseCurrencyForm({ currencies, baseCurrencyCode, onSaved }: Props) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const [pending, setPending] = useState(false);
  // PROTOTYPE: the fake status, shared with the app-wide alert.
  const change$ = useBaseCurrencyChange();
  const [clearing, setClearing] = useState<{ code: string; count: number } | null>(null);

  async function change(code: string, clearBudgetAmounts: boolean) {
    setError(null);
    setSaved(false);
    setSkipped(0);
    setPending(true);
    try {
      // PROTOTYPE: PUT /settings answers 202 with the status; nothing is awaited.
      change$.start(code);
      setClearing(null);
    } catch (e) {
      const count = lockedBudgetCount(e);
      if (count !== null) {
        setClearing({ code, count });
      } else if (e instanceof ApiError && e.code === 'revalue_failed') {
        // The currency itself is saved, so the page data is refreshed.
        setClearing(null);
        setError('Your base currency was saved, but some values were not converted. Save again to finish.');
        await onSaved();
      } else {
        setClearing(null);
        setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
      }
    } finally {
      setPending(false);
    }
  }

  const status = change$.status;
  const running = status?.state === 'running';
  const failed = status?.state === 'failed';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void change(String(new FormData(event.currentTarget).get('baseCurrencyCode')), false);
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle id={`${id}-title`} role="heading" aria-level={2} className="text-lg">
          Base currency
        </CardTitle>
        <CardDescription className="max-w-prose">
          Amounts are mirrored in this currency at the exchange rate of the transaction day. After a change, existing
          accounts and transactions are re-expressed in the new currency in the background, one account at a time; their own currency
          amounts never change.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form aria-labelledby={`${id}-title`} onSubmit={handleSubmit} className="grid max-w-md gap-4">
          <Field>
            <FieldLabel htmlFor={`${id}-base`}>Currency</FieldLabel>
            <NativeSelect id={`${id}-base`} name="baseCurrencyCode" defaultValue={change$.status?.baseCurrencyCode ?? baseCurrencyCode ?? ''} required>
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
                    value={(status.accountsDone / status.accountsTotal) * 100}
                    aria-label={`Converting accounts to ${status.baseCurrencyCode}`}
                    aria-valuetext={`${status.accountsDone} of ${status.accountsTotal}`}
                  />
                </>
              ) : (
                <Alert variant="destructive">
                  <AlertDescription>
                    Converting accounts to {status.baseCurrencyCode} stopped at {status.accountsDone} of{' '}
                    {status.accountsTotal}. {status.error}
                  </AlertDescription>
                </Alert>
              )}
              <p className="text-sm text-muted-foreground">Totals may be off until every account is converted.</p>
              {failed && (
                <Button
                  type="button"
                  variant="outline"
                  className="justify-self-start"
                  onClick={() => change$.start(status.baseCurrencyCode)}
                >
                  Try again
                </Button>
              )}
            </div>
          )}
          <FormError message={error} />
          {/* role=status announces the confirmation politely. */}
          {change$.finished && !running && !failed && (
            <p role="status" className="text-sm text-muted-foreground">
              Saved.
            </p>
          )}
          {change$.finished && change$.finished.skipped > 0 && !running && !failed && (
            <Alert variant="warning">
              <AlertDescription>
                {change$.finished?.skipped} {change$.finished?.skipped === 1 ? 'value' : 'values'} had no exchange rate for their day and keep their
                previous base-currency value.
              </AlertDescription>
            </Alert>
          )}
          <Button type="submit" variant="outline" disabled={pending} className="justify-self-start">
            Save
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
