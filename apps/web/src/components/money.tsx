import type { CSSProperties } from 'react';
import { useAmountsHidden } from '~/components/hide-amounts';
import { formatMoney, negate } from '~/lib/format';
import { cn } from '~/lib/utils';

const NBSP = '\u00a0';

/**
 * An amount in Inter with tabular figures, so digits line up in columns. Meaning never rests on colour alone:
 * the sign is always printed.
 *
 * - `flow` is for movements stored as positive decimals whose direction comes from the transaction type:
 *   income gets "+" in the success colour, an expense gets "−" in the body colour.
 * - `change` is for a difference such as a net result: always signed, coloured by its sign.
 * - Without either the amount is a level (a balance, a total): plain, and red only when it is below zero.
 *
 * `wrap` is for an amount in a narrow column: when the amount is wider than the column (11 digits and more), it
 * breaks onto a second line after the currency code instead of being cut off. It is an inline block, so next to a
 * label ("Spent") the line breaks after the label first, and the amount itself breaks only if it is still too wide.
 *
 * `fit` puts the number of characters in the CSS variable `--money-chars` (only while the amount shows), so a
 * caller's font size can shrink a long amount to fit its box on one line (the dashboard's KPI cards).
 *
 * While amounts are hidden ("Hide amounts" in the sidebar footer) the whole output is replaced: "••••" in
 * `text-subtle` for the eye and "amount hidden" for screen readers, with no figure, sign, currency or colour.
 * `formatMoney` is not called then, so no figure reaches the page. The caller's layout classes stay.
 */
export function Money({
  amount,
  currency,
  flow,
  change = false,
  wrap = false,
  fit = false,
  className,
}: {
  amount: string;
  currency: string;
  flow?: 'in' | 'out';
  change?: boolean;
  wrap?: boolean;
  fit?: boolean;
  className?: string;
}) {
  const hidden = useAmountsHidden();
  if (hidden) {
    return (
      // `text-subtle` comes last, so `cn` drops any colour the caller passed.
      <span data-slot="money" data-masked="" className={cn('whitespace-nowrap tabular-nums', className, 'text-subtle')}>
        <span aria-hidden="true">••••</span>
        <span className="sr-only">amount hidden</span>
      </span>
    );
  }
  const value = flow === 'out' ? negate(amount) : amount;
  const text = formatMoney({ amount: value, currency, sign: flow || change ? 'always' : 'auto' });
  const negative = text.startsWith('−');
  const positive = text.startsWith('+');
  // With `wrap` the no-break space after the code becomes a plain one, the only place the amount can break.
  const space = wrap ? text.indexOf(NBSP) : -1;
  return (
    <span
      data-slot="money"
      className={cn(
        'whitespace-nowrap tabular-nums',
        space > 0 && 'inline-block whitespace-normal',
        flow === 'in' && 'text-success',
        change && positive && 'text-success',
        !flow && negative && 'text-destructive',
        className,
      )}
      style={fit ? ({ '--money-chars': text.length } as CSSProperties) : undefined}
    >
      {space > 0 ? `${text.slice(0, space)} ${text.slice(space + 1)}` : text}
    </span>
  );
}
