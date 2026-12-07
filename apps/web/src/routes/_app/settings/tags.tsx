import { createFileRoute, useRouter } from '@tanstack/react-router';
import { TagsPanel } from '~/components/tags-panel';
import { listTagsFn } from '~/server/api';

export const Route = createFileRoute('/_app/settings/tags')({
  loader: async () => ({ tags: await listTagsFn() }),
  head: () => ({ meta: [{ title: 'Tags - Settings - money-tracker.online' }] }),
  component: TagsPage,
});

function TagsPage() {
  const { tags } = Route.useLoaderData();
  const router = useRouter();
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Tags</h1>
      <TagsPanel tags={tags} onChanged={() => router.invalidate({ sync: true })} />
    </>
  );
}
