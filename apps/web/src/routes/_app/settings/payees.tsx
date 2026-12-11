import { createFileRoute, useRouter } from '@tanstack/react-router';
import { IgnoredNamesPanel } from '~/components/ignored-names-panel';
import { PayeesPanel } from '~/components/payees-panel';
import { listIgnoredPayeeNamesFn, listPayeesFn } from '~/server/api';

export const Route = createFileRoute('/_app/settings/payees')({
  loader: async () => {
    const [payees, ignoredNames] = await Promise.all([listPayeesFn(), listIgnoredPayeeNamesFn()]);
    return { payees, ignoredNames };
  },
  head: () => ({ meta: [{ title: 'Payees - Settings - money-tracker.online' }] }),
  component: PayeesPage,
});

function PayeesPage() {
  const { payees, ignoredNames } = Route.useLoaderData();
  const router = useRouter();
  const reload = () => router.invalidate({ sync: true });
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Payees</h1>
      <PayeesPanel payees={payees} onChanged={reload} />
      <IgnoredNamesPanel names={ignoredNames} onChanged={reload} />
    </>
  );
}
