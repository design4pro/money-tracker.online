import { useAmountsHidden } from '~/components/hide-amounts';
import { formatMoney, negate } from '~/lib/format';
import { cn } from '~/lib/utils';

/**
 * An amount in Inter with tabular figures, so digits line up in columns. Meaning never rests on colour alone:
 * the sign is always printed.
 *
 * - `flow` is for movements stored as positive decimals whose direction comes from the transaction type:
 *   income gets "+" in the success colour, an expense gets "−" in the body colour.
 * - `change` is for a difference such as a net result: always signed, coloured by its sign.
 * - Without either the amount is a level (a balance, a total): plain, and red only when it is below zero.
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
  className,
}: {
  amount: string;
  currency: string;
  flow?: 'in' | 'out';
  change?: boolean;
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
  return (
    <span
      data-slot="money"
      className={cn(
        'whitespace-nowrap tabular-nums',
        flow === 'in' && 'text-success',
        change && positive && 'text-success',
        !flow && negative && 'text-destructive',
        className,
      )}
    >
      {text}
    </span>
  );
}
