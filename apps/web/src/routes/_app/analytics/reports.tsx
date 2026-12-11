import { createFileRoute } from '@tanstack/react-router';
import { PivotReport } from '~/components/pivot-report';
import { PageDataError } from '~/components/route-status';
import { Alert, AlertDescription } from '~/components/ui/alert';
import { parsePivotSearch, pivotView, type PivotParams, type PivotSearch } from '~/lib/pivot-report';
import { resolveReportRange } from '~/lib/report-range';
import { getPivotFn, listCategoriesFn } from '~/server/api';

/** The Reports tab: the pivot table of the report range. */
export const Route = createFileRoute('/_app/analytics/reports')({
  validateSearch: (search: Record<string, unknown>): PivotParams => parsePivotSearch(search),
  // Only what the report is asked for: sorting and shading change the table alone.
  loaderDeps: ({ search }) => {
    const { from, to, granularity, month, rows, measure }: PivotSearch = search;
    return { from, to, granularity, month, rows, measure };
  },
  loader: async ({ deps }) => {
    const range = resolveReportRange(deps, new Date().toISOString().slice(0, 10));
    const { rows, measure } = pivotView(deps);
    const shape = { rows, measure };
    const [report, categories] = await Promise.all([getPivotFn({ data: { ...range, ...shape } }), listCategoriesFn()]);
    return { report, categories, range, shape };
  },
  component: ReportsTab,
});

function ReportsTab() {
  const { report, categories, range, shape } = Route.useLoaderData();
  // The rows and the measure are the loaded report's, so the labels never run ahead of the figures.
  const view = { ...pivotView(Route.useSearch()), ...shape };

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
