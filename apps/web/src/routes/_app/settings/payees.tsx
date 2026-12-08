import { createFileRoute, useRouter } from '@tanstack/react-router';
import { PayeesPanel } from '~/components/payees-panel';
import { listPayeesFn } from '~/server/api';

export const Route = createFileRoute('/_app/settings/payees')({
  loader: async () => ({ payees: await listPayeesFn() }),
  head: () => ({ meta: [{ title: 'Payees - Settings - money-tracker.online' }] }),
  component: PayeesPage,
});

function PayeesPage() {
  const { payees } = Route.useLoaderData();
  const router = useRouter();
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Payees</h1>
      <PayeesPanel payees={payees} onChanged={() => router.invalidate({ sync: true })} />
    </>
  );
}
