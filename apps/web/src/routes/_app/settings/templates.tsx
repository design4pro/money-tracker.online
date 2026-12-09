import { createFileRoute, useRouter } from '@tanstack/react-router';
import { TemplatesPanel } from '~/components/templates-panel';
import { listAccountsFn, listCategoriesFn, listTransactionTemplatesFn } from '~/server/api';

export const Route = createFileRoute('/_app/settings/templates')({
  loader: async () => {
    const [templates, accounts, categories] = await Promise.all([
      listTransactionTemplatesFn(),
      listAccountsFn(),
      listCategoriesFn(),
    ]);
    return { templates, accounts, categories };
  },
  head: () => ({ meta: [{ title: 'Templates - Settings - money-tracker.online' }] }),
  component: TemplatesPage,
});

function TemplatesPage() {
  const { templates, accounts, categories } = Route.useLoaderData();
  const router = useRouter();
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Templates</h1>
      <TemplatesPanel
        templates={templates}
        accounts={accounts}
        categories={categories}
        onChanged={() => router.invalidate({ sync: true })}
      />
    </>
  );
}
