import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';

const rows = [
  { label: 'Groceries', amount: '-48.20', currency: 'EUR' },
  { label: 'Salary', amount: '+3,200.00', currency: 'EUR' },
  { label: 'Train ticket', amount: '-12.50', currency: 'GBP' },
];

/** Static illustration of the ledger. Amounts carry a sign and the figures use the data font. */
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
                className={`font-mono tabular-nums ${row.amount.startsWith('+') ? 'text-success' : 'text-foreground'}`}
              >
                {row.amount} {row.currency}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
