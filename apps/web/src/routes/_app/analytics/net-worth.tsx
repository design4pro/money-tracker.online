import { createFileRoute } from '@tanstack/react-router';
import { NetWorthHistoryCard } from '~/components/net-worth-history-card';
import { PageDataError } from '~/components/route-status';
import { resolveReportRange } from '~/lib/report-range';
import { getNetWorthHistoryFn } from '~/server/api';

/** The Net worth tab. */
export const Route = createFileRoute('/_app/analytics/net-worth')({
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => ({
    history: await getNetWorthHistoryFn({ data: resolveReportRange(deps, new Date().toISOString().slice(0, 10)) }),
  }),
  component: NetWorthTab,
});

function NetWorthTab() {
  const { history } = Route.useLoaderData();

  if (!history) return <PageDataError what="Analytics" />;
  return <NetWorthHistoryCard history={history} />;
}
