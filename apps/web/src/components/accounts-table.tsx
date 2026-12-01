import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { formatMoney } from '~/lib/money';

import type { AccountDto } from '@mt/shared';

export function AccountsTable({ accounts }: { accounts: AccountDto[] }) {
  if (accounts.length === 0) return <p className="text-muted-foreground">No accounts yet.</p>;

  return (
    <Table aria-label="Accounts">
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Name</TableHead>
          <TableHead scope="col">Category</TableHead>
          <TableHead scope="col" className="text-right">
            Balance
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {accounts.map((account) => (
          <TableRow key={account.id}>
            <TableCell>{account.name}</TableCell>
            <TableCell>{account.category}</TableCell>
            <TableCell className="text-right tabular-nums">
              {formatMoney({ amount: account.currentBalance, currency: account.currencyCode })}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
