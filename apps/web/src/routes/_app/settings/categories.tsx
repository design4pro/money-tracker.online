import { createFileRoute, useRouter } from '@tanstack/react-router';
import { CategoriesPanel } from '~/components/categories-panel';
import { listCategoriesFn } from '~/server/api';

export const Route = createFileRoute('/_app/settings/categories')({
  loader: () => listCategoriesFn(),
  head: () => ({ meta: [{ title: 'Categories - Settings - money-tracker.online' }] }),
  component: CategoriesPage,
});

function CategoriesPage() {
  const categories = Route.useLoaderData();
  const router = useRouter();
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Categories</h1>
      <CategoriesPanel categories={categories} onChanged={() => router.invalidate({ sync: true })} />
    </>
  );
}
