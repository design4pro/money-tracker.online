import { createFileRoute, useRouter } from '@tanstack/react-router';
import { ImportExportPanel } from '~/components/import-export-panel';
import { listImportBatchesFn } from '~/server/api';

export const Route = createFileRoute('/_app/data')({
  loader: async () => ({ batches: await listImportBatchesFn() }),
  head: () => ({ meta: [{ title: 'Import and export - money-tracker.online' }] }),
  component: DataPage,
});

function DataPage() {
  const { batches } = Route.useLoaderData();
  const router = useRouter();
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Import and export</h1>
      <ImportExportPanel batches={batches} onChanged={() => router.invalidate()} />
    </>
  );
}
