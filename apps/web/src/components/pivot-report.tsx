import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { ScrollArea, ScrollBar } from '~/components/ui/scroll-area';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { MEASURE_LABELS, pivotCellFilters, ROWS_LABELS, shownRows, type PivotView } from '~/lib/pivot-report';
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

/** An amount's box keeps its width, so hiding amounts moves nothing. */
const AMOUNT = 'ml-auto block w-40 text-right';

/**
 * The pivot of a report range: a row per category, subcategory, payee or tag and a column per period, with totals. Each
 * cell of a row opens the transactions behind it, where the transaction list can show exactly those.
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

  function toggle(id: string) {
    const next = new Set(expanded);
    if (!next.delete(id)) next.add(id);
    setExpanded(next);
  }

  /** One of a row's figures, a link to its transactions where there is one. */
  function figure(row: PivotRowDto, amount: string, dates: ReportRange, period: string) {
    const filters = pivotCellFilters(row, view, dates, categories);
    const money = <Money amount={amount} currency={currency} fit={AMOUNT_BOX} />;
    return (
      <span className={AMOUNT}>
        {filters ? (
          <Link to="/transactions" search={filters} className="relative underline-offset-4 hover:underline">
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
                    {columns.map((column) => (
                      <TableHead key={column.key} scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                        {column.label}
                      </TableHead>
                    ))}
                    <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                      Total
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shownRows(pivot.rows, expanded).map((row) => (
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
                      {columns.map((column) => (
                        <TableCell key={column.key}>
                          {figure(
                            row,
                            row.values[column.key]!,
                            { from: column.periodStart, to: column.periodEnd },
                            column.label,
                          )}
                        </TableCell>
                      ))}
                      <TableCell className="font-semibold">{figure(row, row.total, range, 'total')}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow className="bg-muted even:bg-muted hover:bg-muted">
                    <TableHead scope="row" className={STICKY}>
                      Total
                    </TableHead>
                    {columns.map((column) => (
                      <TableCell key={column.key}>{total(pivot.columnTotals[column.key]!)}</TableCell>
                    ))}
                    <TableCell className="font-semibold">{total(pivot.grandTotal)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
              <ScrollBar orientation="horizontal" />
            </ScrollArea>
            <p className="text-sm text-muted-foreground">
              A figure can differ from its transaction list. The list may include transactions left out of statistics,
              and it doesn’t show refunds already subtracted from the figure.
            </p>
            {view.rows === 'tag' && (
              <p className="text-sm text-muted-foreground">
                A transaction with several tags counts under each of them, but only once in the totals.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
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
