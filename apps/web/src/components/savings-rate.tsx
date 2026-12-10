import { formatChangePercent, formatPercent } from '~/lib/format';

/** The share of income saved, in percent. `null` means there was no income, so there is no share to give. */
export function SavingsRate({ rate }: { rate: number | null }) {
  if (rate === null) {
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">no income</span>
      </>
    );
  }
  // Spending more than came in: the true minus, as on every other figure.
  return rate < 0 ? formatChangePercent(rate) : formatPercent(rate);
}
