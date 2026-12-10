import { Sankey, useChartWidth, type SankeyLinkProps, type SankeyNodeProps } from 'recharts';
import { SERIES_VAR } from '~/components/charts';
import { Money } from '~/components/money';
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from '~/components/ui/chart';
import { MAX_SLICES } from '~/lib/shares';

import type { MoneyFlowDto, MoneyFlowNodeDto, MoneyFlowNodeKind } from '@mt/shared';

const KIND_COLORS: Partial<Record<MoneyFlowNodeKind, string>> = {
  hub: 'var(--color-chart-income)',
  saved: 'var(--color-chart-income)',
  deficit: 'var(--color-chart-warning)',
  other: 'var(--color-chart-other)',
};

/**
 * Each node's colour by its id. Categories take the categorical colours in order, each side from the first; the 7th and
 * later of a side are the neutral "other" colour, so no two categories of a side share a categorical one.
 */
export function moneyFlowColors(nodes: readonly MoneyFlowNodeDto[]): Map<string, string> {
  const used = { source: 0, expense: 0 };
  return new Map(
    nodes.map(({ id, kind }) => {
      if (kind !== 'source' && kind !== 'expense') return [id, KIND_COLORS[kind]!];
      const series = used[kind]++;
      return [id, SERIES_VAR(series < MAX_SLICES ? series : null)];
    }),
  );
}

const CONFIG = {} satisfies ChartConfig;

/** A node as the chart draws it, with the decimal string its figure is printed from. */
interface ChartNode {
  name: string;
  amount: string;
  color: string;
  side: 'in' | 'hub' | 'out';
}

/**
 * The money flow as a Sankey diagram: sources on the left, the total in the middle, where it went on the right, each
 * named beside its bar. Plot values are numbers for geometry only; the tooltip prints the decimal strings through
 * `Money`, so Hide amounts masks them. The table beside the chart holds the same figures, so the chart takes no keyboard
 * focus (no accessibility layer).
 */
export function MoneyFlowChart({ moneyFlow, currency }: { moneyFlow: MoneyFlowDto; currency: string }) {
  const colors = moneyFlowColors(moneyFlow.nodes);
  const index = new Map(moneyFlow.nodes.map((node, i) => [node.id, i]));
  const hubAt = index.get('hub')!;
  const nodes: ChartNode[] = moneyFlow.nodes.map((node, i) => ({
    name: node.label,
    amount: node.amount,
    color: colors.get(node.id)!,
    side: i < hubAt ? 'in' : i > hubAt ? 'out' : 'hub',
  }));
  const links = moneyFlow.links.map((link) => {
    const source = index.get(link.source)!;
    const target = index.get(link.target)!;
    return {
      source,
      target,
      // oxlint-disable-next-line mt/money-no-float -- sizes the link; the figure shown comes from `amount`, the decimal string
      value: Number(link.amount),
      amount: link.amount,
      // A link has the colour of its end that is not the total.
      color: nodes[source === hubAt ? target : source]!.color,
    };
  });

  return (
    <ChartContainer config={CONFIG} className="aspect-auto h-96 w-full" role="img" aria-label="Money flow chart">
      <Sankey
        data={{ nodes, links }}
        accessibilityLayer={false}
        // The API's order: largest first, then Other, then Saved or From savings.
        sort={false}
        nodePadding={18}
        nodeWidth={10}
        // Room above for the total's name.
        margin={{ top: 20, right: 1, bottom: 4, left: 1 }}
        node={(props) => <FlowNode {...props} />}
        link={(props) => <FlowLink {...props} />}
      >
        <ChartTooltip
          content={
            <ChartTooltipContent
              formatter={(_value, name, item) => (
                <span className="flex w-full justify-between gap-4">
                  <span>{name}</span>
                  {/* A Sankey tooltip item wraps the node or link it names in a `payload` of its own. */}
                  <Money
                    amount={(item.payload as { payload: { amount: string } }).payload.amount}
                    currency={currency}
                  />
                </span>
              )}
              hideLabel
            />
          }
        />
      </Sankey>
    </ChartContainer>
  );
}

/** The width a character of a node's name takes, at most, in the chart's 12px text. */
const CHAR_WIDTH = 7;

function FlowNode({ x, y, width, height, payload }: SankeyNodeProps) {
  const { name, color, side } = payload as unknown as ChartNode;
  // The names of both sides point inwards, so each has under half the chart; a longer one is cut (the table has it).
  const room = Math.max(4, Math.floor(((useChartWidth() ?? 0) / 2 - 24) / CHAR_WIDTH));
  const label = name.length > room ? `${name.slice(0, room - 1)}…` : name;
  const text =
    side === 'hub'
      ? { x: x + width / 2, y: y - 8, textAnchor: 'middle' as const }
      : {
          x: side === 'in' ? x + width + 6 : x - 6,
          y: y + height / 2,
          textAnchor: side === 'in' ? ('start' as const) : ('end' as const),
          dominantBaseline: 'central' as const,
        };
  return (
    <g>
      <rect className="recharts-sankey-node" x={x} y={y} width={width} height={Math.max(height, 1)} fill={color} />
      <text {...text} className="pointer-events-none fill-foreground">
        {label}
      </text>
    </g>
  );
}

function FlowLink({
  sourceX,
  sourceY,
  sourceControlX,
  targetX,
  targetY,
  targetControlX,
  linkWidth,
  payload,
}: SankeyLinkProps) {
  return (
    <path
      className="recharts-sankey-link"
      d={`M${sourceX},${sourceY}C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`}
      fill="none"
      stroke={(payload as unknown as { color: string }).color}
      strokeOpacity={0.35}
      strokeWidth={Math.max(linkWidth, 1)}
    />
  );
}
