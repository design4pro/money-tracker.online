import { createFileRoute, useRouter } from '@tanstack/react-router';
import { AutomationsPanel } from '~/components/automations-panel';
import { listAccountsFn, listCategoriesFn, listPayeesFn, listTagsFn, listTransactionAutomationsFn } from '~/server/api';

// The trailing underscore of `transactions_` keeps this page out of the Transactions route, which would otherwise
// render it inside the transaction list.
export const Route = createFileRoute('/_app/transactions_/automations')({
  loader: async () => {
    const [automations, accounts, categories, payees, tags] = await Promise.all([
      listTransactionAutomationsFn(),
      listAccountsFn(),
      listCategoriesFn(),
      listPayeesFn(),
      listTagsFn(),
    ]);
    return { automations, lookups: { accounts, categories, payees, tags } };
  },
  head: () => ({ meta: [{ title: 'Automations - Transactions - money-tracker.online' }] }),
  component: AutomationsPage,
});

function AutomationsPage() {
  const { automations, lookups } = Route.useLoaderData();
  const router = useRouter();
  return (
    <AutomationsPanel automations={automations} lookups={lookups} onChanged={() => router.invalidate({ sync: true })} />
  );
}
