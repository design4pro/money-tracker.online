import { Money } from '~/components/money';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';

import type { AccountDto } from '@mt/shared';

export type AccountAction = 'edit' | 'adjust' | 'delete' | 'archive' | 'unarchive';

interface Props {
  accounts: AccountDto[];
  /** Adds the action buttons to every row. */
  onAction?: (action: AccountAction, account: AccountDto) => void;
}

export function AccountsTable({ accounts, onAction }: Props) {
  if (accounts.length === 0) return <p className="text-muted-foreground">No accounts yet.</p>;

  return (
    <Table aria-label="Accounts">
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Name</TableHead>
          <TableHead scope="col">Category</TableHead>
          <TableHead scope="col">Status</TableHead>
          <TableHead scope="col" className="text-right">
            Balance
          </TableHead>
          {onAction && (
            <TableHead scope="col">
              <span className="sr-only">Actions</span>
            </TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {accounts.map((account) => {
          const archived = account.status === 'archived';
          const act = (action: AccountAction, text: string) => (
            <Button
              variant="outline"
              size="sm"
              aria-label={`${text} account ${account.name}`}
              onClick={() => onAction?.(action, account)}
            >
              {text}
            </Button>
          );
          return (
            <TableRow key={account.id}>
              <TableCell>{account.name}</TableCell>
              <TableCell>{account.category}</TableCell>
              <TableCell>
                <Badge variant={archived ? 'secondary' : 'outline'}>{archived ? 'Archived' : 'Active'}</Badge>
              </TableCell>
              <TableCell className="text-right">
                <Money amount={account.currentBalance} currency={account.currencyCode} />
              </TableCell>
              {onAction && (
                <TableCell className="flex flex-wrap justify-end gap-2">
                  {act('edit', 'Edit')}
                  {act('adjust', 'Adjust balance')}
                  {act(archived ? 'unarchive' : 'archive', archived ? 'Unarchive' : 'Archive')}
                  {act('delete', 'Delete')}
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
