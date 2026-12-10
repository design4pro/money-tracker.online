import { createFileRoute } from '@tanstack/react-router';
import { PivotReport } from '~/components/pivot-report';
import { PageDataError } from '~/components/route-status';
import { Alert, AlertDescription } from '~/components/ui/alert';
import { parsePivotSearch, pivotView, type PivotSearch } from '~/lib/pivot-report';
import { resolveReportRange } from '~/lib/report-range';
import { getPivotFn, listCategoriesFn } from '~/server/api';

/** The Reports tab: the pivot table of the report range. */
export const Route = createFileRoute('/_app/analytics/reports')({
  validateSearch: (search: Record<string, unknown>): Pick<PivotSearch, 'rows' | 'measure'> => parsePivotSearch(search),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const range = resolveReportRange(deps, new Date().toISOString().slice(0, 10));
    const view = pivotView(deps);
    const [report, categories] = await Promise.all([getPivotFn({ data: { ...range, ...view } }), listCategoriesFn()]);
    return { report, categories, range, view };
  },
  component: ReportsTab,
});

function ReportsTab() {
  const { report, categories, range, view } = Route.useLoaderData();

  if (!report) return <PageDataError what="Analytics" />;
  if ('problem' in report) {
    return (
      <Alert>
        <AlertDescription>{report.problem.charAt(0).toUpperCase() + report.problem.slice(1)}</AlertDescription>
      </Alert>
    );
  }
  return <PivotReport pivot={report.pivot} range={range} view={view} categories={categories} />;
}
