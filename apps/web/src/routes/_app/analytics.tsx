import { createFileRoute, Link, Outlet, useRouterState } from '@tanstack/react-router';
import { PivotControls } from '~/components/pivot-controls';
import { ReportRangeControl } from '~/components/report-range-control';
import { PageDataError } from '~/components/route-status';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { ANALYTICS_TABS } from '~/lib/navigation';
import { GRANULARITIES, resolveReportRange, type ReportSearch } from '~/lib/report-range';
import { getAnalyticsContextFn } from '~/server/api';

import { MONTH_PATTERN } from '@mt/shared';

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const matching = (value: unknown, pattern: RegExp) =>
  typeof value === 'string' && pattern.test(value) ? value : undefined;

/** Analytics and its tabs: the heading, the report range every tab shares, and the tabs, each a page of its own. */
export const Route = createFileRoute('/_app/analytics')({
  validateSearch: (search: Record<string, unknown>): ReportSearch => ({
    from: matching(search.from, DAY_PATTERN),
    to: matching(search.to, DAY_PATTERN),
    granularity: GRANULARITIES.find((granularity) => granularity === search.granularity),
    month: matching(search.month, MONTH_PATTERN),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const today = new Date().toISOString().slice(0, 10);
    return { context: await getAnalyticsContextFn(), today, range: resolveReportRange(deps, today) };
  },
  head: () => ({ meta: [{ title: 'Analytics - money-tracker.online' }] }),
  component: AnalyticsLayout,
});

function AnalyticsLayout() {
  const { context, today, range } = Route.useLoaderData();
  const pathname = useRouterState({ select: (state) => state.location.pathname.replace(/\/$/, '') });
  const tab = ANALYTICS_TABS.find(({ to }) => to === pathname)?.to ?? '/analytics';

  if (!context) return <PageDataError what="Analytics" />;
  if (!context.currencyCode) {
    return (
      <>
        <h1 className="mb-6 text-2xl font-semibold">Analytics</h1>
        <p>
          Choose a base currency in{' '}
          <Link to="/settings" className="text-link underline underline-offset-4">
            Settings
          </Link>{' '}
          first. The figures are shown in it.
        </p>
      </>
    );
  }
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="text-2xl">Analytics</h1>
        <div className="flex flex-wrap items-center gap-2">
          {tab === '/analytics/reports' && <PivotControls />}
          <ReportRangeControl range={range} today={today} earliestDate={context.earliestDate} />
        </div>
      </div>
      <Tabs value={tab} className="gap-4">
        <TabsList aria-label="Analytics reports">
          {ANALYTICS_TABS.map(({ to, label }) => (
            <TabsTrigger key={to} value={to} asChild>
              {/* The other tabs open on the same range and grouping. */}
              <Link to={to} search={true}>
                {label}
              </Link>
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={tab}>
          <Outlet />
        </TabsContent>
      </Tabs>
    </>
  );
}
