import { shareText } from '~/components/charts';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { MoneyFlowChart, moneyFlowColors } from '~/components/money-flow-chart';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { formatRange } from '~/lib/report-range';
import { cn } from '~/lib/utils';

import type { MoneyFlowDto, MoneyFlowFoldedDto, MoneyFlowNodeDto } from '@mt/shared';

/** Where the income of a report range went: a Sankey diagram, then every node of it as a table. */
export function MoneyFlowCard({ moneyFlow }: { moneyFlow: MoneyFlowDto }) {
  const currency = moneyFlow.currencyCode ?? '';

  return (
    <Card variant="layer" role="region" aria-labelledby="money-flow-title" className="min-w-0">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} id="money-flow-title" className="text-lg">
          Money flow
        </CardTitle>
        <CardDescription>{formatRange(moneyFlow)}. Refunds reduce their category’s spending.</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-6">
        {moneyFlow.nodes.length === 0 ? (
          <p className="text-muted-foreground">No money flow in this range.</p>
        ) : (
          <>
            <MoneyFlowChart moneyFlow={moneyFlow} currency={currency} />
            <MoneyFlowTable nodes={moneyFlow.nodes} currency={currency} />
          </>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Below a 28rem table each row takes two lines, the name and the share, then the amount: the two fixed columns would
 * leave the name no room. Literal, so Tailwind finds the classes.
 */
const NARROW = {
  block: '@max-[28rem]:block',
  row: '@max-[28rem]:grid @max-[28rem]:grid-cols-[minmax(0,1fr)_auto] @max-[28rem]:gap-x-3 @max-[28rem]:py-2',
  cell: '@max-[28rem]:p-0',
  name: '@max-[28rem]:col-start-1 @max-[28rem]:row-start-1 @max-[28rem]:h-auto',
  share: '@max-[28rem]:col-start-2 @max-[28rem]:row-start-1',
  amount: '@max-[28rem]:col-span-2 @max-[28rem]:row-start-2',
};

/**
 * Every node of the diagram in its order, with its share of income and its amount: what comes in, the total, what goes
 * out. The categories folded into an Other node follow it, indented. A node's swatch has its colour in the diagram.
 */
function MoneyFlowTable({ nodes, currency }: { nodes: MoneyFlowNodeDto[]; currency: string }) {
  const colors = moneyFlowColors(nodes);
  const hubAt = nodes.findIndex((node) => node.kind === 'hub');
  const row = (node: MoneyFlowFoldedDto, key: string, color?: string) => (
    <TableRow key={key} className={NARROW.row}>
      <TableHead
        scope="row"
        className={cn('font-normal whitespace-normal wrap-break-word', NARROW.cell, NARROW.name, !color && 'pl-7')}
      >
        <span className="flex items-center gap-2">
          {color && <span aria-hidden="true" className="size-3 shrink-0 rounded-sm" style={{ background: color }} />}
          {node.label}
        </span>
      </TableHead>
      <TableCell className={cn('text-right tabular-nums text-muted-foreground', NARROW.cell, NARROW.share)}>
        {node.shareOfIncome === null ? '—' : shareText({ percent: node.shareOfIncome, amount: node.amount })}
      </TableCell>
      <TableCell className={cn('text-right', NARROW.cell, NARROW.amount)}>
        <Money amount={node.amount} currency={currency} fit={AMOUNT_BOX} />
      </TableCell>
    </TableRow>
  );
  const withFolded = (node: MoneyFlowNodeDto) => [
    row(node, node.id, colors.get(node.id)),
    ...(node.folded ?? []).map((folded) => row(folded, `${node.id}:${folded.categoryId ?? 'uncategorized'}`)),
  ];
  const group = (name: string, members: MoneyFlowNodeDto[]) =>
    members.length > 0 && (
      <TableBody className={NARROW.block}>
        <TableRow className={NARROW.row}>
          <TableHead scope="rowgroup" colSpan={3} className={cn('text-muted-foreground', NARROW.cell, NARROW.name)}>
            {name}
          </TableHead>
        </TableRow>
        {members.flatMap(withFolded)}
      </TableBody>
    );

  return (
    <div className="@container min-w-0">
      <Table aria-label="Money flow figures" className={cn('table-fixed max-w-3xl', NARROW.block)}>
        <TableHeader className="@max-[28rem]:sr-only">
          <TableRow>
            <TableHead scope="col">Name</TableHead>
            <TableHead scope="col" className="w-32 text-right">
              Share of income
            </TableHead>
            <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
              Amount
            </TableHead>
          </TableRow>
        </TableHeader>
        {group('Money in', nodes.slice(0, hubAt))}
        <TableBody className={cn('font-semibold', NARROW.block)}>{withFolded(nodes[hubAt]!)}</TableBody>
        {group('Money out', nodes.slice(hubAt + 1))}
      </Table>
    </div>
  );
}
