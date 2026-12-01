import { createFileRoute } from '@tanstack/react-router';
import { TransactionsTable } from '~/components/transactions-table';
import { listAccountsFn, listTransactionsFn } from '~/server/api';

export const Route = createFileRoute('/_app/transactions')({
  validateSearch: (search: Record<string, unknown>): { accountId?: string } => ({
    accountId: typeof search.accountId === 'string' ? search.accountId : undefined,
  }),
  loaderDeps: ({ search }) => ({ accountId: search.accountId }),
  loader: async ({ deps }) => {
    const [accounts, page] = await Promise.all([listAccountsFn(), listTransactionsFn({ data: deps })]);
    return { accounts, page };
  },
  head: () => ({ meta: [{ title: 'Transactions - money-tracker.online' }] }),
  component: TransactionsPage,
});

function TransactionsPage() {
  const { accounts, page } = Route.useLoaderData();
  const { accountId } = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Transactions</h1>
      <div className="mb-4 flex items-center gap-2">
        <label htmlFor="account-filter" className="text-sm font-medium">
          Account
        </label>
        <select
          id="account-filter"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={accountId ?? ''}
          onChange={(event) => navigate({ search: { accountId: event.target.value || undefined } })}
        >
          <option value="">All accounts</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </select>
      </div>
      {/* Keyed by the filter so the "load more" state resets when it changes. */}
      <TransactionsTable key={accountId ?? 'all'} accounts={accounts} initialPage={page} accountId={accountId} />
    </>
  );
}
