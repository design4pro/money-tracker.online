import { Money } from '~/components/money';
import { formatPercent } from '~/lib/format';
import { barPercent, type Slice } from '~/lib/shares';

/** Fixed chart palette tokens (DESIGN.md, Colors); series 8 and later share the neutral "other". */
const SERIES_VAR = (series: number | null) =>
  series === null ? 'var(--mt-chart-other)' : `var(--mt-chart-${series + 1})`;

const RADIUS = 15.9155; // circumference 100, so dash lengths are percentages
const SWATCH_SHAPES = [
  'rounded-full',
  'rounded-sm',
  'rounded-none',
  'rounded-full',
  'rounded-sm',
  'rounded-none',
  'rounded-full',
];

/**
 * Spending structure. The ring is decoration (`aria-hidden`); the legend beside it names every slice with its
 * percent and amount, so no information rests on colour. Each swatch also differs in shape.
 */
export function SpendingStructure({ slices, currency }: { slices: Slice<never>[]; currency: string }) {
  let offset = 0;
  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg viewBox="0 0 36 36" className="size-32 shrink-0 -rotate-90" aria-hidden="true">
        <circle cx="18" cy="18" r={RADIUS} fill="none" stroke="var(--mt-hairline)" strokeWidth="5" />
        {slices.map((slice) => {
          const dash = (
            <circle
              key={slice.key}
              cx="18"
              cy="18"
              r={RADIUS}
              fill="none"
              stroke={SERIES_VAR(slice.series)}
              strokeWidth="5"
              strokeDasharray={`${slice.percent} ${100 - slice.percent}`}
              strokeDashoffset={-offset}
            />
          );
          offset += slice.percent;
          return dash;
        })}
      </svg>
      <ul
        className="grid min-w-0 flex-1 basis-60 grid-cols-[minmax(0,1fr)] gap-1.5 text-sm"
        aria-label="Spending structure"
      >
        {slices.map((slice) => (
          <li key={slice.key} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`size-3 shrink-0 ${SWATCH_SHAPES[slice.series ?? 6]}`}
              style={{ background: SERIES_VAR(slice.series) }}
            />
            <span className="min-w-0 truncate">{slice.label}</span>
            <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">{formatPercent(slice.percent)}</span>
            <Money amount={slice.amount} currency={currency} className="min-w-24 shrink-0 text-right" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Income and expenses per month as paired bars. The table beside the chart holds the same figures. */
export function TrendChart({
  months,
  max,
}: {
  months: { month: string; label: string; income: string; expense: string }[];
  max: string;
}) {
  return (
    <div aria-hidden="true">
      <div className="flex h-40 items-end gap-3 border-b">
        {months.map((m) => (
          <div key={m.month} className="flex h-full flex-1 items-end justify-center gap-1">
            <span className="w-3 rounded-t bg-success" style={{ height: `${barPercent(m.income, max)}%` }} />
            <span
              className="w-3 rounded-t bg-destructive"
              style={{
                height: `${barPercent(m.expense, max)}%`,
                backgroundImage:
                  'repeating-linear-gradient(135deg, transparent 0 3px, rgb(255 255 255 / 0.45) 3px 5px)',
              }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-3 text-xs text-muted-foreground">
        {months.map((m) => (
          <span key={m.month} className="flex-1 text-center">
            {m.label}
          </span>
        ))}
      </div>
      <p className="mt-3 flex gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-success" /> Income
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-destructive" /> Expenses (hatched)
        </span>
      </p>
    </div>
  );
}
