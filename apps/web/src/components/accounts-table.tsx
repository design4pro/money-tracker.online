import { Money } from '~/components/money';
import { RowActions } from '~/components/row-actions';
import { Badge } from '~/components/ui/badge';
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
                <TableCell className="text-right">
                  <RowActions
                    label={`account ${account.name}`}
                    actions={[
                      { label: 'Edit', onSelect: () => onAction('edit', account) },
                      { label: 'Adjust balance', onSelect: () => onAction('adjust', account) },
                      archived
                        ? { label: 'Unarchive', onSelect: () => onAction('unarchive', account) }
                        : { label: 'Archive', onSelect: () => onAction('archive', account) },
                      { label: 'Delete', onSelect: () => onAction('delete', account), destructive: true },
                    ]}
                  />
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
