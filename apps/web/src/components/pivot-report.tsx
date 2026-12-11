import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, Download } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useAmountsHidden } from '~/components/hide-amounts';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { ScrollArea, ScrollBar } from '~/components/ui/scroll-area';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { Toggle } from '~/components/ui/toggle';
import { formatChangePercent } from '~/lib/format';
import {
  columnChange,
  figureIn,
  heatScale,
  MEASURE_LABELS,
  nextSort,
  NO_PREVIOUS_DATA,
  pivotCellFilters,
  pivotCsv,
  ROWS_LABELS,
  shownRows,
  sortRows,
  TOTAL_COLUMN,
  type HeatLevel,
  type PivotSearch,
  type PivotView,
} from '~/lib/pivot-report';
import { formatRange, labelPeriods, type ResolvedReportRange } from '~/lib/report-range';
import { cn } from '~/lib/utils';

import type { CategoryDto, PivotDto, PivotRowDto, ReportRange } from '@mt/shared';

/** The first column stays put while the others scroll under it, so it takes its row's opaque background. */
const STICKY = 'sticky left-0 z-10 w-40 bg-inherit whitespace-normal wrap-break-word sm:w-52';
/** Stops a focused cell from staying hidden under the sticky column: the scroll padding is that column's width. */
const CLEAR_OF_STICKY =
  '**:data-[slot=scroll-area-viewport]:scroll-pl-40 sm:**:data-[slot=scroll-area-viewport]:scroll-pl-52';
/** Zebra and hover as in every table, but opaque, for the sticky column. An expanded row keeps its stripe. */
const ROW =
  'bg-card even:bg-elevated hover:bg-[color-mix(in_oklab,var(--color-fill)_50%,var(--color-card))] has-aria-expanded:bg-card even:has-aria-expanded:bg-elevated';

/** A shaded cell per heatmap step, each with the text colour that reads on it. */
const HEAT: Record<HeatLevel, string> = {
  0: '',
  1: 'bg-chart-seq-1 text-on-seq-1',
  2: 'bg-chart-seq-2 text-on-seq-2',
  3: 'bg-chart-seq-3 text-on-seq-3',
  4: 'bg-chart-seq-4 text-on-seq-4',
  5: 'bg-chart-seq-5 text-on-seq-5',
};

/** An amount's box keeps its width, so hiding amounts moves nothing. */
const AMOUNT = 'ml-auto block w-40 text-right';

/**
 * The pivot of a report range: a row per category, subcategory, payee or tag and a column per period, with totals. Each
 * cell of a row opens the transactions behind it, where the transaction list can show exactly those. A column's
 * heading sorts the rows by it; the figures can be shaded by size and show their change from the column before, and the
 * table downloads as CSV.
 */
export function PivotReport({
  pivot,
  range,
  view,
  categories,
}: {
  pivot: PivotDto;
  range: ResolvedReportRange;
  view: PivotView;
  categories: CategoryDto[];
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const currency = pivot.currencyCode ?? '';
  const columns = labelPeriods({ ...range, periods: pivot.columns });
  const title = `${MEASURE_LABELS[view.measure]} by ${ROWS_LABELS[view.rows].one.toLowerCase()}`;
  const keys = columns.map((column) => column.key);
  const rows = shownRows(sortRows(pivot.rows, view.sort), expanded);
  const hidden = useAmountsHidden();
  // Shading tells the sizes apart, so hidden amounts have none.
  const scales =
    view.heatmap && !hidden ? new Map([...keys, TOTAL_COLUMN].map((key) => [key, heatScale(pivot.rows, key)])) : null;
  const navigate = useNavigate();

  function show(change: Pick<PivotSearch, 'sort' | 'order' | 'heatmap' | 'change'>) {
    void navigate({ to: '.', search: (previous) => ({ ...previous, ...change }), resetScroll: false });
  }

  function download() {
    const csv = pivotCsv({
      heading: ROWS_LABELS[view.rows].one,
      columns,
      rows,
      columnTotals: pivot.columnTotals,
      grandTotal: pivot.grandTotal,
      change: view.change,
    });
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${view.measure}-by-${view.rows}-${range.from}-to-${range.to}.csv`;
    link.click();
    // After the click has started the download, which some browsers do only once this task ends.
    setTimeout(() => URL.revokeObjectURL(url));
  }

  /** A column's heading: a button that sorts the rows by it. */
  function sortHeading(key: string, label: string) {
    const order = view.sort?.column === key ? view.sort.order : undefined;
    const Icon = order === 'asc' ? ArrowUp : order === 'desc' ? ArrowDown : ArrowUpDown;
    return (
      <TableHead
        key={key}
        scope="col"
        aria-sort={order && (order === 'asc' ? 'ascending' : 'descending')}
        className={`${AMOUNT_COLUMN} text-right`}
      >
        <Button
          variant="ghost"
          size="sm"
          className="-mr-2 ml-auto flex w-fit px-2 font-semibold pointer-coarse:min-h-11"
          onClick={() => {
            const next = nextSort(view.sort, key);
            show({ sort: next?.column, order: next?.order === 'asc' ? 'asc' : undefined });
          }}
        >
          <Icon aria-hidden="true" className={cn(!order && 'text-muted-foreground')} />
          {label}
        </Button>
      </TableHead>
    );
  }

  /** A figure's change from the column before, under the figure, while the table shows changes. */
  const changeUnder = (values: Record<string, string>, index: number, shaded: boolean) =>
    view.change && <Change percent={columnChange(values, keys, index)} shaded={shaded} />;

  function toggle(id: string) {
    const next = new Set(expanded);
    if (!next.delete(id)) next.add(id);
    setExpanded(next);
  }

  /** One of a row's figures, a link to its transactions where there is one. */
  function figure(row: PivotRowDto, amount: string, dates: ReportRange, period: string, shaded: boolean) {
    const filters = pivotCellFilters(row, view, dates, categories);
    // On shading a figure takes the cell's text colour, one below zero too: its sign still says so.
    const money = (
      <Money amount={amount} currency={currency} fit={AMOUNT_BOX} className={shaded ? 'text-inherit' : undefined} />
    );
    return (
      <span className={AMOUNT}>
        {filters ? (
          <Link
            to="/transactions"
            search={filters}
            className={cn(
              'relative underline-offset-4 hover:underline',
              // The focus ring is drawn against the card, which it stands out from at every step.
              shaded && 'focus-visible:bg-card focus-visible:text-foreground',
            )}
          >
            {money}
            <span className="sr-only">
              , {row.label}, {period}: show transactions
            </span>
          </Link>
        ) : (
          money
        )}
      </span>
    );
  }

  /** A row's cell in a period or in the total column. */
  function cell(row: PivotRowDto, column: string, content: (shaded: boolean) => ReactNode, className?: string) {
    const level = scales?.get(column)?.(figureIn(row, column)!) ?? 0;
    return (
      <TableCell key={column} data-heat={level || undefined} className={cn(className, HEAT[level])}>
        {content(level > 0)}
      </TableCell>
    );
  }

  const total = (amount: string) => (
    <span className={AMOUNT}>
      <Money amount={amount} currency={currency} fit={AMOUNT_BOX} />
    </span>
  );

  return (
    <Card variant="layer" aria-labelledby="pivot-title" className="min-w-0">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} id="pivot-title" className="text-lg">
          {title}
        </CardTitle>
        <CardDescription>{formatRange(range)}</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-3">
        {pivot.rows.length === 0 ? (
          <p className="text-muted-foreground">No {MEASURE_LABELS[view.measure].toLowerCase()} in this range.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Toggle
                variant="outline"
                size="sm"
                pressed={view.heatmap}
                onPressedChange={(on) => show({ heatmap: on || undefined })}
              >
                Heatmap
              </Toggle>
              <Toggle
                variant="outline"
                size="sm"
                pressed={view.change}
                onPressedChange={(on) => show({ change: on || undefined })}
              >
                Change vs previous
              </Toggle>
              <Button variant="outline" size="sm" className="ml-auto pointer-coarse:min-h-11" onClick={download}>
                <Download aria-hidden="true" />
                Download CSV
              </Button>
            </div>
            {/* The scroll area does the scrolling, so the table's own container lets it. */}
            <ScrollArea className={cn('**:data-[slot=table-container]:overflow-visible', CLEAR_OF_STICKY)}>
              {/* Fixed widths: the names (at least 10rem) and 11rem (`AMOUNT_COLUMN`) for each period and the total. */}
              <Table
                aria-label={title}
                className="table-fixed"
                style={{ minWidth: `${10 + 11 * (columns.length + 1)}rem` }}
              >
                <TableHeader>
                  <TableRow className="bg-card">
                    <TableHead scope="col" className={STICKY}>
                      {ROWS_LABELS[view.rows].one}
                    </TableHead>
                    {columns.map((column) => sortHeading(column.key, column.label))}
                    {sortHeading(TOTAL_COLUMN, 'Total')}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.id} className={ROW}>
                      <TableHead scope="row" className={cn(STICKY, 'py-2', row.kind === 'child' && 'pl-8 font-normal')}>
                        {row.kind === 'parent' ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="-ml-2 h-auto min-h-8 max-w-full justify-start px-2 text-left font-semibold whitespace-normal max-sm:gap-1 max-sm:has-[>svg]:px-1 pointer-coarse:min-h-11"
                            aria-expanded={expanded.has(row.id)}
                            onClick={() => toggle(row.id)}
                          >
                            <ChevronRight
                              aria-hidden="true"
                              className={cn('transition-transform', expanded.has(row.id) && 'rotate-90')}
                            />
                            <RowName row={row} />
                          </Button>
                        ) : (
                          <RowName row={row} />
                        )}
                      </TableHead>
                      {columns.map((column, index) =>
                        cell(row, column.key, (shaded) => (
                          <>
                            {figure(
                              row,
                              row.values[column.key]!,
                              { from: column.periodStart, to: column.periodEnd },
                              column.label,
                              shaded,
                            )}
                            {changeUnder(row.values, index, shaded)}
                          </>
                        )),
                      )}
                      {cell(
                        row,
                        TOTAL_COLUMN,
                        (shaded) => figure(row, row.total, range, 'total', shaded),
                        'font-semibold',
                      )}
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow className="bg-muted even:bg-muted hover:bg-muted">
                    <TableHead scope="row" className={STICKY}>
                      Total
                    </TableHead>
                    {columns.map((column, index) => (
                      <TableCell key={column.key}>
                        {total(pivot.columnTotals[column.key]!)}
                        {changeUnder(pivot.columnTotals, index, false)}
                      </TableCell>
                    ))}
                    <TableCell className="font-semibold">{total(pivot.grandTotal)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
              <ScrollBar orientation="horizontal" />
            </ScrollArea>
            {view.heatmap && (
              <p className="text-sm text-muted-foreground">
                {hidden
                  ? 'Shading is off while amounts are hidden.'
                  : 'The shading compares the figures within each column.'}
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              A figure can differ from its transaction list. The list may include transactions left out of statistics,
              and it doesn’t show refunds already subtracted from the figure.
            </p>
            {view.rows === 'tag' && (
              <p className="text-sm text-muted-foreground">
                A transaction with several tags counts under each of them, but only once in the totals.
              </p>
            )}
            {view.rows === 'payee' && view.measure === 'expense' && (
              <p className="text-sm text-muted-foreground">
                A refund under a different payee, or with no payee, is subtracted only from the totals.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** A change from the previous column. It tells how the figures compare, so it is hidden along with them. */
function Change({ percent, shaded }: { percent: number | null; shaded: boolean }) {
  const hidden = useAmountsHidden();
  return (
    <span
      data-slot="change"
      className={cn('mt-0.5 block text-right text-caption font-normal tabular-nums', !shaded && 'text-subtle')}
    >
      {hidden ? (
        <>
          <span aria-hidden="true">••••</span>
          <span className="sr-only">change hidden</span>
        </>
      ) : percent === null ? (
        NO_PREVIOUS_DATA
      ) : (
        <>
          {formatChangePercent(percent)}
          <span className="sr-only"> from the previous column</span>
        </>
      )}
    </span>
  );
}

/** A row's name, with its category or tag colour beside it. */
function RowName({ row }: { row: PivotRowDto }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 sm:gap-2">
      {row.color && (
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
      )}
      <span className="min-w-0">{row.label}</span>
    </span>
  );
}
