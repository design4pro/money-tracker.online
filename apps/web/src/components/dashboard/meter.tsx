import { useAmountsHidden } from '~/components/hide-amounts';
import { Progress } from '~/components/ui/progress';
import { formatPercent } from '~/lib/format';
import { cn } from '~/lib/utils';

export type MeterTone = 'brand' | 'income' | 'warning' | 'expense' | 'neutral';

/** The indicator's colour per tone. Literal class names, so Tailwind finds them; brand keeps the shadcn indicator. */
const TONE: Record<MeterTone, string> = {
  brand: '',
  income: '*:data-[slot=progress-indicator]:bg-chart-income',
  warning: '*:data-[slot=progress-indicator]:bg-chart-warning',
  expense: '*:data-[slot=progress-indicator]:bg-chart-expense',
  // A target or a comparison, such as the share of a month usually spent by today.
  neutral: '*:data-[slot=progress-indicator]:bg-chart-neutral',
};

/**
 * A share as a bar on the `fill` track, with the percentage in a 4rem box at the line's end (Goals' box). The bar stops
 * at 100% and the box prints the share, "112%" included. With no share the bar is empty, the box reads "—" and
 * `valueText` names why. With `percent={false}` it is the bar alone, for a share printed above it.
 *
 * It reads Hide amounts itself and then hides as Goals do: the bar is an empty track with no value ("progress hidden")
 * and no colour, and the percent box stays, empty, so nothing moves.
 */
export function Meter({
  label,
  share,
  tone = 'brand',
  percent = true,
  valueText,
}: {
  /** The bar's name, such as "Food: share of budget spent". */
  label: string;
  share: number | null;
  tone?: MeterTone;
  percent?: boolean;
  /** The bar's spoken value when there is no share. */
  valueText?: string;
}) {
  const hidden = useAmountsHidden();
  const shown = !hidden && share !== null;
  const bar = (
    <Progress
      value={hidden ? null : Math.min(share ?? 0, 100)}
      className={cn('bg-fill', shown && TONE[tone])}
      aria-label={label}
      aria-valuetext={hidden ? 'progress hidden' : share === null ? valueText : formatPercent(share)}
    />
  );
  if (!percent) return bar;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_4rem] items-center gap-2">
      {bar}
      <span className="h-5 text-right text-sm text-muted-foreground tabular-nums">
        {hidden ? null : share === null ? <span aria-hidden="true">—</span> : formatPercent(share)}
      </span>
    </div>
  );
}
