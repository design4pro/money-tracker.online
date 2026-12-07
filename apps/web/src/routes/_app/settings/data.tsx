import { createFileRoute, useRouter } from '@tanstack/react-router';
import { DeleteUserForm } from '~/components/delete-user-form';
import { ImportExportPanel } from '~/components/import-export-panel';
import { RestoreBackupForm } from '~/components/restore-backup-form';
import { DEMO_REFUSAL, isDemoUser } from '~/lib/demo';
import { listImportBatchesFn } from '~/server/api';

export const Route = createFileRoute('/_app/settings/data')({
  loader: async () => ({ batches: await listImportBatchesFn() }),
  head: () => ({ meta: [{ title: 'Import and export - Settings - money-tracker.online' }] }),
  component: DataPage,
});

function DataPage() {
  const { batches } = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  const router = useRouter();
  const demo = isDemoUser(user);
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Import and export</h1>
      {/* One card a row; two from a 64rem content width (Export and Import, then Restore and Delete). */}
      <div className="@container">
        <div className="grid items-start gap-6 @5xl:grid-cols-2">
          <ImportExportPanel batches={batches} onChanged={() => router.invalidate({ sync: true })} />
          <RestoreBackupForm
            onRestored={() => router.invalidate({ sync: false })}
            refusal={demo ? DEMO_REFUSAL.restore : undefined}
          />
          <DeleteUserForm
            email={user.email}
            refusal={demo ? DEMO_REFUSAL.deleteAccount : undefined}
            onDeleted={async () => {
              await router.invalidate({ sync: false });
              await router.navigate({ to: '/login' });
            }}
          />
        </div>
      </div>
    </>
  );
}
