import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Select } from '~/components/ui/select';
import { ApiError, apiSend } from '~/lib/api-client';
import { formatMoney } from '~/lib/money';

import { ACCOUNT_CATEGORIES } from '@mt/shared';
import type { AccountDto } from '@mt/shared';

interface PanelProps {
  account: AccountDto;
  onDone: () => void | Promise<void>;
  onCancel: () => void;
}

/** Card whose heading takes focus when it opens, so keyboard and screen reader users land in the panel. */
function Panel({ title, children }: { title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="text-lg" tabIndex={-1} ref={heading}>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** Runs one API call for a panel and keeps its pending and error state. */
function useSubmit(onDone: PanelProps['onDone'], describe?: (error: ApiError) => string | undefined) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(call: () => Promise<unknown>) {
    setError(null);
    setPending(true);
    try {
      await call();
      await onDone();
    } catch (e) {
      const custom = e instanceof ApiError ? describe?.(e) : undefined;
      setError(custom ?? (e instanceof Error ? e.message : 'Something went wrong. Try again.'));
    } finally {
      setPending(false);
    }
  }
  return { error, pending, submit };
}

export function EditAccountPanel({ account, onDone, onCancel }: PanelProps) {
  const id = useId();
  const { error, pending, submit } = useSubmit(onDone);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void submit(() =>
      apiSend('PATCH', `/api/accounts/${account.id}`, {
        name: String(data.get('name')),
        category: String(data.get('category')),
        excludeFromStats: data.get('excludeFromStats') === 'on',
      }),
    );
  }

  return (
    <Panel title={`Edit account ${account.name}`}>
      <form onSubmit={handleSubmit} className="grid max-w-md gap-4">
        <div className="grid gap-2">
          <Label htmlFor={`${id}-name`}>Name</Label>
          <Input id={`${id}-name`} name="name" required maxLength={255} defaultValue={account.name} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-category`}>Account type</Label>
          <Select id={`${id}-category`} name="category" defaultValue={account.category}>
            {ACCOUNT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <input
            id={`${id}-exclude`}
            name="excludeFromStats"
            type="checkbox"
            defaultChecked={account.excludeFromStats}
          />
          <Label htmlFor={`${id}-exclude`}>Exclude from statistics</Label>
        </div>
        <FormError message={error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            Save changes
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/** Sets the balance to a counted value; the difference is recorded as a transaction. */
export function AdjustBalancePanel({ account, onDone, onCancel }: PanelProps) {
  const id = useId();
  const { error, pending, submit } = useSubmit(onDone, (e) =>
    e.status === 409 ? 'The balance changed in the meantime. Close this panel and try again.' : undefined,
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const balance = String(new FormData(event.currentTarget).get('balance')).trim();
    void submit(() =>
      apiSend('POST', `/api/accounts/${account.id}/adjust-balance`, {
        balance,
        expectedBalance: account.currentBalance,
      }),
    );
  }

  return (
    <Panel title={`Adjust balance of ${account.name}`}>
      <form onSubmit={handleSubmit} className="grid max-w-md gap-4">
        <p>
          Current balance: {formatMoney({ amount: account.currentBalance, currency: account.currencyCode })}. The
          difference is recorded as an income or expense transaction.
        </p>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-balance`}>New balance</Label>
          <Input
            id={`${id}-balance`}
            name="balance"
            inputMode="decimal"
            required
            defaultValue={account.currentBalance}
          />
        </div>
        <FormError message={error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            Adjust balance
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/** An account with transactions cannot be deleted; the panel points to archiving instead. */
export function DeleteAccountPanel({ account, onDone, onCancel }: PanelProps) {
  const { error, pending, submit } = useSubmit(onDone, (e) =>
    e.status === 409 ? 'This account has transactions, so it cannot be deleted. Archive it instead.' : undefined,
  );

  return (
    <Panel title={`Delete account ${account.name}`}>
      <div className="grid max-w-md gap-4">
        <p>Delete this account permanently? This cannot be undone.</p>
        <FormError message={error} />
        <div className="flex gap-2">
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() => submit(() => apiSend('DELETE', `/api/accounts/${account.id}`))}
          >
            Delete account
          </Button>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </Panel>
  );
}
