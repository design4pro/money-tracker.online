import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AccountForm } from '~/components/account-form';
import { AdjustBalancePanel, DeleteAccountPanel, EditAccountPanel } from '~/components/account-panels';
import { AccountsTable, type AccountAction } from '~/components/accounts-table';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { apiSend } from '~/lib/api-client';
import { offeredCurrencies } from '~/lib/currencies';
import { getSettingsFn, listAccountsFn, listCurrenciesFn } from '~/server/api';

import type { AccountDto } from '@mt/shared';

export const Route = createFileRoute('/_app/accounts')({
  // `add` opens the "Add account" dialog, as the sidebar's add link does.
  validateSearch: (search: Record<string, unknown>): { add?: true } =>
    search.add === true || search.add === 'true' ? { add: true } : {},
  loader: async () => {
    const [accounts, currencies, settings] = await Promise.all([listAccountsFn(), listCurrenciesFn(), getSettingsFn()]);
    return {
      accounts,
      currencies: offeredCurrencies(currencies, settings, accounts),
      includeCreditLimit: settings.includeCreditLimitInStats,
    };
  },
  head: () => ({ meta: [{ title: 'Accounts - money-tracker.online' }] }),
  component: AccountsPage,
});

type Panel = { kind: 'edit' | 'adjust' | 'delete'; account: AccountDto };

function AccountsPage() {
  const { accounts, currencies, includeCreditLimit } = Route.useLoaderData();
  const router = useRouter();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { add } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const addButton = useRef<HTMLButtonElement>(null);

  // The parameter only opens the dialog; it is dropped at once, so a reload or Back does not open it again.
  useEffect(() => {
    if (!add) return;
    setAdding(true);
    void navigate({ search: {}, replace: true });
  }, [add, navigate]);

  const done = async () => {
    setPanel(null);
    await router.invalidate({ sync: true });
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
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-2xl">Accounts</h1>
        <Button ref={addButton} variant="outline" onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" />
          Add account
        </Button>
      </div>
      <FormDialog
        open={adding}
        onClose={() => setAdding(false)}
        title="Add account"
        anchor="top"
        returnFocus={addButton}
      >
        <AccountForm
          currencies={currencies}
          onCreated={async () => {
            setAdding(false);
            await router.invalidate({ sync: true });
          }}
          onCancel={() => setAdding(false)}
        />
      </FormDialog>
      {Active && panel && (
        <Active
          key={`${panel.kind}-${panel.account.id}`}
          account={panel.account}
          onDone={done}
          onCancel={() => setPanel(null)}
        />
      )}
      <FormError message={error} />
      <AccountsTable accounts={accounts} onAction={handleAction} includeCreditLimit={includeCreditLimit} />
    </>
  );
}
