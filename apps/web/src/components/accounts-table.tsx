import { Archive, ArchiveRestore, Pencil, Scale, Trash2 } from 'lucide-react';
import { Money } from '~/components/money';
import { RowActions, type RowAction } from '~/components/row-actions';
import { Badge } from '~/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { cn } from '~/lib/utils';

import { ACCOUNT_CATEGORIES, ACCOUNT_CATEGORY_LABELS, type AccountCategory } from '@mt/shared';
import type { AccountDto } from '@mt/shared';

/** The label of an account type; a type the app does not know shows as stored. */
function typeLabel(category: string): string {
  return (ACCOUNT_CATEGORIES as readonly string[]).includes(category)
    ? ACCOUNT_CATEGORY_LABELS[category as AccountCategory]
    : category;
}

export type AccountAction = 'edit' | 'adjust' | 'delete' | 'archive' | 'unarchive';

interface Props {
  accounts: AccountDto[];
  /** Adds the row actions to every row. */
  onAction?: (action: AccountAction, account: AccountDto) => void;
}

/**
 * List pattern (DESIGN.md, Tables): below a 48rem container each row has two lines: the name, then the type (and
 * "Archived"). The balance sits beside both in a fixed 8.5rem column, so hiding amounts leaves the name as wide as it
 * was; a balance too long for one line at 12px breaks after its currency code into the second line. That second line
 * holds 12 digits: "987,654,321,098.765" is 19 characters, 19 × 0.6em × 12px = 136.8px, about 8.5rem (136px).
 * In the table the balance's box is 11rem (column 12rem), which holds 24 characters on one line at 12px (172.8px).
 */
const LIST_ROW =
  '@max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_8.5rem] @max-3xl:items-center @max-3xl:gap-x-3 @max-3xl:gap-y-0.5 @max-3xl:px-3 @max-3xl:py-2.5';
const LIST_ROW_ACTIONS = '@max-3xl:grid-cols-[minmax(0,1fr)_8.5rem_auto]';

export function AccountsTable({ accounts, onAction }: Props) {
  if (accounts.length === 0) return <p className="py-6 text-muted-foreground">No accounts yet.</p>;

  return (
    <div className="@container">
      <Table aria-label="Accounts" className="table-fixed @max-3xl:block">
        <TableHeader className="@max-3xl:hidden">
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col">Name</TableHead>
            <TableHead scope="col" className="w-36">
              Category
            </TableHead>
            <TableHead scope="col" className="w-28">
              Status
            </TableHead>
            <TableHead scope="col" className="w-48 text-right">
              Balance
            </TableHead>
            {onAction && (
              <TableHead scope="col" className="w-22">
                <span className="sr-only">Actions</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody className="@max-3xl:block">
          {accounts.map((account) => {
            const archived = account.status === 'archived';
            const items: RowAction[] = onAction
              ? [
                  { label: 'Adjust balance', icon: Scale, onSelect: () => onAction('adjust', account) },
                  archived
                    ? { label: 'Unarchive', icon: ArchiveRestore, onSelect: () => onAction('unarchive', account) }
                    : { label: 'Archive', icon: Archive, onSelect: () => onAction('archive', account) },
                  { label: 'Delete', icon: Trash2, destructive: true, onSelect: () => onAction('delete', account) },
                ]
              : [];
            return (
              <TableRow key={account.id} className={cn(LIST_ROW, onAction && LIST_ROW_ACTIONS)}>
                <TableCell
                  className="truncate font-medium @max-3xl:col-start-1 @max-3xl:row-start-1 @max-3xl:p-0"
                  title={account.name}
                >
                  {account.name}
                </TableCell>
                <TableCell className="truncate text-muted-foreground @max-3xl:col-start-1 @max-3xl:row-start-2 @max-3xl:inline @max-3xl:p-0 @max-3xl:text-caption">
                  {typeLabel(account.category)}
                  {/* In the list layout the status follows the type, and only when it is not the usual one. */}
                  {archived && <span className="hidden @max-3xl:inline"> · Archived</span>}
                </TableCell>
                <TableCell className="@max-3xl:hidden">
                  <Badge variant={archived ? 'secondary' : 'outline'}>{archived ? 'Archived' : 'Active'}</Badge>
                </TableCell>
                {/* In the table the balance stays on one line in its 11rem box; in the list it may take both lines. */}
                <TableCell className="text-right [--amount-box:11rem] @max-3xl:col-start-2 @max-3xl:row-span-2 @max-3xl:row-start-1 @max-3xl:flex @max-3xl:items-center @max-3xl:justify-end @max-3xl:self-stretch @max-3xl:p-0 @max-3xl:[--amount-box:8.5rem]">
                  <Money
                    amount={account.currentBalance}
                    currency={account.currencyCode}
                    fit="var(--amount-box)"
                    wrap
                    className="@3xl:whitespace-nowrap"
                  />
                </TableCell>
                {onAction && (
                  <TableCell className="py-1 @max-3xl:col-start-3 @max-3xl:row-span-2 @max-3xl:row-start-1 @max-3xl:p-0">
                    <RowActions
                      name={`account ${account.name}`}
                      primary={{ label: 'Edit', icon: Pencil, onSelect: () => onAction('edit', account) }}
                      items={items}
                      collapse
                    />
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
