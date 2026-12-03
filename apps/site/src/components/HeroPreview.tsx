import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';

/**
 * Amounts in the app's money format (DESIGN.md, Money): sign, ISO code, a no-break space, then the figure. The minus
 * is a true minus sign (U+2212). Income is green; an expense keeps the body colour.
 */
const rows = [
  { label: 'Groceries', amount: '\u2212EUR\u00a048.20', income: false },
  { label: 'Salary', amount: '+EUR\u00a03,200.00', income: true },
  { label: 'Train ticket', amount: '\u2212GBP\u00a012.50', income: false },
];

/** Static illustration of the ledger. Amounts use tabular figures, as in the app. */
export function HeroPreview() {
  return (
    <Card role="img" aria-label="Example list of transactions in euro and pound" className="bg-recessed shadow-none">
      <CardHeader>
        <CardTitle className="text-base">Recent transactions</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border">
          {rows.map((row) => (
            <li key={row.label} className="flex items-center justify-between gap-4 py-3">
              <span>{row.label}</span>
              <span
                className={`text-right whitespace-nowrap tabular-nums ${row.income ? 'text-success' : 'text-foreground'}`}
              >
                {row.amount}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
