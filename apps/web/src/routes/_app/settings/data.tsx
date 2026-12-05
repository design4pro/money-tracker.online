import { createFileRoute, useRouter } from '@tanstack/react-router';
import { DeleteUserForm } from '~/components/delete-user-form';
import { ImportExportPanel } from '~/components/import-export-panel';
import { RestoreBackupForm } from '~/components/restore-backup-form';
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
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Import and export</h1>
      {/* One card a row; two from a 64rem content width (Export and Import, then Restore and Delete). */}
      <div className="@container">
        <div className="grid items-start gap-6 @5xl:grid-cols-2">
          <ImportExportPanel batches={batches} onChanged={() => router.invalidate()} />
          <RestoreBackupForm onRestored={() => router.invalidate()} />
          <DeleteUserForm
            email={user.email}
            onDeleted={async () => {
              await router.invalidate();
              await router.navigate({ to: '/login' });
            }}
          />
        </div>
      </div>
    </>
  );
}
