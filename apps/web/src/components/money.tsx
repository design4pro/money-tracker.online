import { formatMoney } from '~/lib/money';
import { cn } from '~/lib/utils';

/**
 * Monospace, tabular amount. Meaning never rests on colour alone: income carries "+", expense "-",
 * and a negative balance keeps the "-" that the formatter already prints.
 * `flow` is for amounts stored as positive decimals whose direction comes from the transaction type.
 */
export function Money({
  amount,
  currency,
  flow,
  className,
}: {
  amount: string;
  currency: string;
  flow?: 'in' | 'out';
  className?: string;
}) {
  const negative = flow === 'out' || (flow === undefined && amount.startsWith('-'));
  return (
    <span
      className={cn(
        'font-mono tabular-nums',
        flow === 'in' && 'text-success',
        negative && 'text-destructive',
        className,
      )}
    >
      {flow === 'in' && '+'}
      {flow === 'out' && '-'}
      {formatMoney({ amount, currency })}
    </span>
  );
}
