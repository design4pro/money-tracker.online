import { Archive, ArchiveRestore, Pencil, Scale, Trash2 } from 'lucide-react';
import { Money } from '~/components/money';
import { RowActions, type RowAction } from '~/components/row-actions';
import { Badge } from '~/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { withOwnFunds } from '~/lib/own-funds';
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
  /** Each balance is the account's own funds: less its credit limit. */
  includeCreditLimit?: boolean;
  /** Adds the row actions to every row. */
  onAction?: (action: AccountAction, account: AccountDto) => void;
}

/**
 * List pattern (DESIGN.md, Tables): below a 48rem container each row has two lines. The name has the first line to
 * itself, with "Archived" after it when the account is archived and the "…" button at the line's end; the name's cell
 * spans the whole line and keeps the button's width (and the gap) free as padding, so the name gets the row less
 * the button. The second line holds the type on the left and the balance on the right, in an 11rem box that never
 * depends on the amount, so hiding amounts moves nothing.
 *
 * The balance's box is 11rem in the table too (column 12rem): 24 characters ("−KWD 987,654,321,098.765") fit on one
 * line at 12px, 24 × 0.6em × 12px = 172.8px. On the second line at 375px the type keeps 131px, enough for the longest
 * ("Current account", 100px); at 320px it keeps 76px and "Current account" is cut.
 */
const LIST_ROW =
  '@max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_11rem] @max-3xl:items-center @max-3xl:gap-x-3 @max-3xl:gap-y-0.5 @max-3xl:px-3 @max-3xl:py-2.5';
/** The name's room for the "…" button (32px, 44px on touch) and the 12px gap before it. */
const LIST_NAME_ACTIONS = '@max-3xl:pr-11 @max-3xl:pointer-coarse:pr-14';

export function AccountsTable({ accounts, onAction, includeCreditLimit = false }: Props) {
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
              <TableRow key={account.id} className={LIST_ROW}>
                {/* The line is 22px tall in the list (the badge's height), so an archived row is as tall as any. */}
                <TableCell
                  className={cn(
                    'font-medium @max-3xl:col-span-2 @max-3xl:col-start-1 @max-3xl:row-start-1 @max-3xl:flex @max-3xl:min-h-5.5 @max-3xl:items-center @max-3xl:gap-2 @max-3xl:p-0',
                    onAction && LIST_NAME_ACTIONS,
                  )}
                >
                  <span className="block truncate" title={account.name}>
                    {account.name}
                  </span>
                  {/* In the list the status shows after the name, and only when it is not the usual one. */}
                  {archived && (
                    <Badge variant="secondary" className="hidden @max-3xl:inline-flex">
                      Archived
                    </Badge>
                  )}
                </TableCell>
                <TableCell
                  className="truncate text-muted-foreground @max-3xl:col-start-1 @max-3xl:row-start-2 @max-3xl:self-baseline @max-3xl:p-0 @max-3xl:text-caption"
                  title={typeLabel(account.category)}
                >
                  {typeLabel(account.category)}
                </TableCell>
                <TableCell className="@max-3xl:hidden">
                  <Badge variant={archived ? 'secondary' : 'outline'}>{archived ? 'Archived' : 'Active'}</Badge>
                </TableCell>
                <TableCell className="text-right @max-3xl:col-start-2 @max-3xl:row-start-2 @max-3xl:self-baseline @max-3xl:p-0">
                  <Money
                    amount={withOwnFunds(account, includeCreditLimit).currentBalance}
                    currency={account.currencyCode}
                    fit="11rem"
                  />
                </TableCell>
                {onAction && (
                  <TableCell className="py-1 @max-3xl:col-start-2 @max-3xl:row-start-1 @max-3xl:justify-self-end @max-3xl:p-0">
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
