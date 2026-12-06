import { useNavigate } from '@tanstack/react-router';
import Big from 'big.js';
import { BalanceAreaChart } from '~/components/charts';
import { ChangeBadge } from '~/components/dashboard/net-worth-widget';
import { WidgetCard } from '~/components/dashboard/widget-card';
import { WidgetEmpty } from '~/components/dashboard/widget-empty';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '~/components/ui/collapsible';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { balanceCaption, type ChangeDay, changeDays } from '~/lib/balance-trend';
import { percentChange } from '~/lib/dashboard-figures';
import { formatDate } from '~/lib/format';
import { monthLabel } from '~/lib/months';

import type { AccountDto, BalanceHistoryDto } from '@mt/shared';

/** How many rows the table lists before the rest sit behind "Show … earlier days". */
const VISIBLE_ROWS = 6;

/** The value of the select's "All accounts" item; an empty value is not allowed. */
const ALL_ACCOUNTS = 'all';

/** Classes of the table's list layout, below a 21rem table: two lines per row, the amount on the second. */
const LIST = '@max-[21rem]:p-0';

/**
 * The days a balance changed, as a table with a fixed layout, so hiding amounts moves nothing. Below a 21rem table (a
 * phone) each row takes two lines: the day, then its balance in a box as wide as the row.
 */
function DaysTable({
  rows,
  currency,
  label,
  head,
}: {
  rows: ChangeDay[];
  currency: string;
  label: string;
  head: boolean;
}) {
  return (
    <Table aria-label={label} className="table-fixed @max-[21rem]:block">
      <TableHeader className={head ? '@max-[21rem]:sr-only' : 'sr-only'}>
        <TableRow>
          <TableHead scope="col">Day</TableHead>
          <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
            Balance
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="@max-[21rem]:block">
        {rows.map((row) => (
          <TableRow
            key={row.date}
            className="@max-[21rem]:grid @max-[21rem]:grid-cols-[minmax(0,1fr)] @max-[21rem]:gap-y-0.5 @max-[21rem]:px-2 @max-[21rem]:py-2"
          >
            <TableHead scope="row" className={`${LIST} @max-[21rem]:h-auto`}>
              {formatDate(row.date)}
            </TableHead>
            <TableCell className={`text-right ${LIST}`}>
              <Money amount={row.balance} currency={currency} fit={AMOUNT_BOX} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * Balance trend: the balance at the end of the chosen month (or today, in the current one), how much it changed since
 * the month before, an area chart of every day and the days the balance changed as a table. The select picks one
 * account or all accounts counted in statistics; the choice is the `account` search parameter.
 */
export function BalanceTrendWidget({
  history,
  month,
  today,
  currency,
  accounts,
  account,
}: {
  /** The month's balance history; null when it could not be loaded. */
  history: BalanceHistoryDto | null;
  month: string;
  /** The UTC day the data was loaded on, `YYYY-MM-DD`. */
  today: string;
  currency: string;
  accounts: AccountDto[];
  /** The chosen account's id; absent for all accounts. */
  account?: string;
}) {
  const navigate = useNavigate();
  const choices = accounts.filter((a) => a.status === 'active' || a.id === account);
  const select = (
    <Select
      value={account ?? ALL_ACCOUNTS}
      onValueChange={(value) => {
        // The page stays where it is, so the select keeps its place on screen with the focus on it.
        void navigate({
          to: '/dashboard',
          search: (prev) => ({ ...prev, account: value === ALL_ACCOUNTS ? undefined : value }),
          resetScroll: false,
        });
      }}
    >
      <SelectTrigger size="sm" aria-label="Account" className="max-w-40">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_ACCOUNTS}>All accounts</SelectItem>
        {choices.map((a) => (
          <SelectItem key={a.id} value={a.id}>
            {a.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  if (!history) {
    return (
      <WidgetCard id="balance-trend" title="Balance trend" action={select}>
        <WidgetEmpty>The balance trend could not be loaded.</WidgetEmpty>
      </WidgetCard>
    );
  }
  const flatZero = new Big(history.opening).eq(0) && history.points.every((p) => new Big(p.balance).eq(0));
  if (history.points.length === 0 || flatZero) {
    return (
      <WidgetCard id="balance-trend" title="Balance trend" action={select}>
        <WidgetEmpty link={{ to: '/transactions', label: 'Add a transaction' }}>
          No balance history for {monthLabel(month)}.
        </WidgetEmpty>
      </WidgetCard>
    );
  }

  const percent = percentChange(history.closing, history.opening);
  const rows = changeDays(history);
  const since = formatDate(rows.at(-1)!.date);
  const shown = rows.slice(0, VISIBLE_ROWS);
  const earlier = rows.slice(VISIBLE_ROWS);

  return (
    <WidgetCard id="balance-trend" title="Balance trend" action={select}>
      <div className="@container grid grid-cols-[minmax(0,1fr)] gap-6">
        <div className="grid content-start gap-4">
          {/* Each figure sits on a line of a fixed height and in a box as wide as its line, as on Net worth. */}
          <div>
            <p className="text-sm text-muted-foreground">{balanceCaption(history, month, today)}</p>
            <p className="@container text-3xl leading-9 font-semibold">
              <Money amount={history.closing} currency={currency} fit="100cqi" fitMin="14px" />
            </p>
          </div>
          <div role="group" aria-labelledby="balance-trend-change">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p id="balance-trend-change" className="text-sm text-muted-foreground">
                Since {since}
              </p>
              {percent !== null && <ChangeBadge percent={percent} />}
            </div>
            <p className="@container text-lg leading-7 font-medium">
              <Money amount={history.change} currency={currency} change fit="100cqi" />
            </p>
          </div>
        </div>
        <BalanceAreaChart points={history.points} currency={currency} />
        <div className="@container min-w-0">
          <DaysTable rows={shown} currency={currency} label="Balance by day" head />
          {earlier.length > 0 && (
            <Collapsible>
              <CollapsibleContent>
                <DaysTable rows={earlier} currency={currency} label="Balance by day, earlier days" head={false} />
              </CollapsibleContent>
              <CollapsibleTrigger asChild>
                <Button variant="link" size="sm" className="px-2">
                  Show {earlier.length} earlier days
                </Button>
              </CollapsibleTrigger>
            </Collapsible>
          )}
        </div>
      </div>
    </WidgetCard>
  );
}
