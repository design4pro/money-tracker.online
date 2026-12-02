import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { AccountForm } from '~/components/account-form';
import { AdjustBalancePanel, DeleteAccountPanel, EditAccountPanel } from '~/components/account-panels';
import { AccountsTable, type AccountAction } from '~/components/accounts-table';
import { FormError } from '~/components/form-error';
import { apiSend } from '~/lib/api-client';
import { offeredCurrencies } from '~/lib/currencies';
import { getSettingsFn, listAccountsFn, listCurrenciesFn } from '~/server/api';

import type { AccountDto } from '@mt/shared';

export const Route = createFileRoute('/_app/accounts')({
  loader: async () => {
    const [accounts, currencies, settings] = await Promise.all([listAccountsFn(), listCurrenciesFn(), getSettingsFn()]);
    return { accounts, currencies: offeredCurrencies(currencies, settings, accounts) };
  },
  head: () => ({ meta: [{ title: 'Accounts - money-tracker.online' }] }),
  component: AccountsPage,
});

type Panel = { kind: 'edit' | 'adjust' | 'delete'; account: AccountDto };

function AccountsPage() {
  const { accounts, currencies } = Route.useLoaderData();
  const router = useRouter();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState<string | null>(null);

  const done = async () => {
    setPanel(null);
    await router.invalidate();
  };

  async function handleAction(action: AccountAction, account: AccountDto) {
    setError(null);
    if (action === 'archive' || action === 'unarchive') {
      try {
        await apiSend('PATCH', `/api/accounts/${account.id}`, { status: action === 'archive' ? 'archived' : 'active' });
        await done();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
      }
      return;
    }
    setPanel({ kind: action, account });
  }

  const Active =
    panel && { edit: EditAccountPanel, adjust: AdjustBalancePanel, delete: DeleteAccountPanel }[panel.kind];

  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Accounts</h1>
      {Active && panel ? (
        <Active
          key={`${panel.kind}-${panel.account.id}`}
          account={panel.account}
          onDone={done}
          onCancel={() => setPanel(null)}
        />
      ) : (
        <AccountForm currencies={currencies} onCreated={() => router.invalidate()} />
      )}
      <FormError message={error} />
      <AccountsTable accounts={accounts} onAction={handleAction} />
    </>
  );
}
