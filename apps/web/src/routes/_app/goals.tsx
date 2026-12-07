import { createFileRoute, useRouter } from '@tanstack/react-router';
import { GoalsPanel } from '~/components/goals-panel';
import { SectionNav } from '~/components/section-nav';
import { PLANNING_LINKS } from '~/lib/navigation';
import { listAccountsFn, listGoalsFn } from '~/server/api';

export const Route = createFileRoute('/_app/goals')({
  loader: async () => {
    const [goals, accounts] = await Promise.all([listGoalsFn(), listAccountsFn()]);
    return { goals, accounts };
  },
  head: () => ({ meta: [{ title: 'Goals - money-tracker.online' }] }),
  component: GoalsPage,
});

function GoalsPage() {
  const { goals, accounts } = Route.useLoaderData();
  const router = useRouter();
  return (
    <>
      <SectionNav label="Planning" links={PLANNING_LINKS} />
      <h1 className="mb-6 text-2xl font-semibold">Goals</h1>
      <GoalsPanel goals={goals} accounts={accounts} onChanged={() => router.invalidate({ sync: true })} />
    </>
  );
}
