import type { ReactNode } from 'react';
import { Meter, type MeterTone } from '~/components/dashboard/meter';
import { useAmountsHidden } from '~/components/hide-amounts';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';

export interface ProgressRow {
  id: string;
  name: string;
  /** Shown before the name, such as an account's avatar. */
  avatar?: ReactNode;
  meter: { label: string; share: number | null; tone: MeterTone; valueText?: string };
  currency: string;
  /** The three figures, in the order of the columns; the last is the result ("Left", "Available"). */
  amounts: [string, string, string];
  /** Words that say the row is over ("overspent", "over limit"), or null. */
  status: string | null;
}

/** The narrow list's classes, below a 44rem table. Literal class names, so Tailwind finds them. */
const LIST_CELL = '@max-[44rem]:p-0';

/**
 * A table of named bars, each with three amounts (Budget's lines, Credit utilization's accounts). From a 44rem table
 * the name with its bar under it takes the free width, then three amount columns, the status word under the last.
 * Below that each row is a list row of three lines: the name with a 4rem status slot at its end, over the bar's
 * percent box, then the bar, then the result's label and its amount in a 10rem box; the middle amounts are left out
 * (the hidden header still names them). Every row has the slot, so the name is cut at the same width whether the row
 * is over or not and whether amounts show, and the status word in it is never cut.
 * While amounts are hidden, the status words go and the bars hide themselves; every box keeps its size.
 */
export function ProgressRows({
  label,
  nameColumn,
  columns,
  rows,
}: {
  label: string;
  /** The first column's name, what a row is ("Line", "Account"). */
  nameColumn: string;
  /** The amount columns' names; the last also labels the result in the list. */
  columns: [string, string, string];
  rows: ProgressRow[];
}) {
  const hidden = useAmountsHidden();
  return (
    <div className="@container min-w-0">
      <Table aria-label={label} className="table-fixed @max-[44rem]:block">
        <TableHeader className="@max-[44rem]:sr-only">
          <TableRow>
            <TableHead scope="col">{nameColumn}</TableHead>
            {columns.map((column) => (
              <TableHead key={column} scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                {column}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody className="@max-[44rem]:block">
          {rows.map((row) => {
            const status = hidden ? null : row.status;
            return (
              <TableRow
                key={row.id}
                className="@max-[44rem]:grid @max-[44rem]:grid-cols-[minmax(0,1fr)] @max-[44rem]:gap-y-1 @max-[44rem]:px-3 @max-[44rem]:py-2"
              >
                <TableHead scope="row" className={`h-auto py-2 align-top font-normal ${LIST_CELL}`}>
                  <span className="flex min-w-0 items-center gap-2">
                    {row.avatar}
                    <span className="min-w-0 flex-1 truncate font-medium" title={row.name}>
                      {row.name}
                    </span>
                    <span className="hidden h-4.5 min-w-16 shrink-0 text-right text-caption whitespace-nowrap text-danger @max-[44rem]:inline">
                      {status}
                    </span>
                  </span>
                  <span className="mt-1 block">
                    <Meter {...row.meter} />
                  </span>
                </TableHead>
                {row.amounts.slice(0, 2).map((amount, i) => (
                  <TableCell key={columns[i]} className="text-right align-top @max-[44rem]:hidden">
                    <Money amount={amount} currency={row.currency} fit={AMOUNT_BOX} />
                  </TableCell>
                ))}
                <TableCell
                  className={`text-right align-top ${LIST_CELL} @max-[44rem]:flex @max-[44rem]:items-baseline @max-[44rem]:justify-between @max-[44rem]:gap-3`}
                >
                  <span className="hidden min-w-0 flex-1 truncate text-left text-caption text-muted-foreground @max-[44rem]:inline">
                    {columns[2]}
                  </span>
                  <span className="block @max-[44rem]:w-40 @max-[44rem]:shrink-0">
                    <Money amount={row.amounts[2]} currency={row.currency} fit={AMOUNT_BOX} />
                  </span>
                  <span className="block h-5 text-caption text-danger @max-[44rem]:hidden">{status}</span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
