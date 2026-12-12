import { Link, useNavigate } from '@tanstack/react-router';
import {
  ArrowLeftRight,
  ChevronRight,
  Clock,
  EyeOff,
  Folder,
  FolderMinus,
  FolderPlus,
  Pencil,
  Repeat,
  RotateCcw,
  Trash2,
  Unlink,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { GroupNet } from '~/components/group-net';
import { useAmountsHidden } from '~/components/hide-amounts';
import { AMOUNT_COLUMN, Money } from '~/components/money';
import { RefundMarker } from '~/components/refund-marker';
import { RowActions, type RowAction } from '~/components/row-actions';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { displayItems } from '~/lib/display-items';
import { formatDate } from '~/lib/format';
import { groupCountText, groupDatesText } from '~/lib/transaction-groups';
import { shortenNote, transferName } from '~/lib/transfers';
import { cn } from '~/lib/utils';
import { listTransactionsFn } from '~/server/api';

import {
  categoryPath,
  type AccountDto,
  type CategoryDto,
  type TransactionDto,
  type PayeeDto,
  type RecurringPaymentDto,
  type TagDto,
  type TransactionFilters,
  type TransactionGroupDto,
  type TransactionPageDto,
} from '@mt/shared';

/** Names a transaction for assistive technology: its note, shortened, or its id when there is none. */
const label = (transaction: TransactionDto) => (transaction.note ? shortenNote(transaction.note) : transaction.id);

/**
 * List pattern (DESIGN.md, Tables): when the table's container is narrower than 48rem, each row becomes a two-line
 * grid. Line one: what it was and the amount. Line two: date and account. Header, account and category cells
 * step aside. The amount has a fixed 7.5rem column, so hiding amounts leaves the text beside it as wide as it was. It
 * spans both lines: an amount too long for one line at 12px breaks after its currency code into the second. A row that
 * pays a recurring payment's occurrence has a third line for its marker.
 */
const LIST_ROW =
  '@max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_7.5rem_auto] @max-3xl:items-center @max-3xl:gap-x-3 @max-3xl:gap-y-0.5 @max-3xl:px-3 @max-3xl:py-2.5';
const LIST_ROW_SELECTABLE = '@max-3xl:grid-cols-[2.25rem_minmax(0,1fr)_7.5rem_auto]';
/** Every cell gets an exact place in the list grid; without a checkbox column each moves one column left. */
const LIST_PLACE = {
  check: '@max-3xl:col-start-1 @max-3xl:row-span-2 @max-3xl:row-start-1',
  date: ['@max-3xl:col-start-1 @max-3xl:row-start-2', '@max-3xl:col-start-2 @max-3xl:row-start-2'],
  description: ['@max-3xl:col-start-1 @max-3xl:row-start-1', '@max-3xl:col-start-2 @max-3xl:row-start-1'],
  amount: [
    '@max-3xl:col-start-2 @max-3xl:row-span-2 @max-3xl:row-start-1 @max-3xl:self-stretch',
    '@max-3xl:col-start-3 @max-3xl:row-span-2 @max-3xl:row-start-1 @max-3xl:self-stretch',
  ],
  /** A third line, under the description and as wide as the rest of the row. */
  recurring: [
    '@max-3xl:col-start-1 @max-3xl:col-end-[-1] @max-3xl:row-start-3',
    '@max-3xl:col-start-2 @max-3xl:col-end-[-1] @max-3xl:row-start-3',
  ],
  actions: [
    '@max-3xl:col-start-3 @max-3xl:row-span-2 @max-3xl:row-start-1',
    '@max-3xl:col-start-4 @max-3xl:row-span-2 @max-3xl:row-start-1',
  ],
} as const;
const LIST_CELL = '@max-3xl:p-0';
const LIST_HIDDEN = '@max-3xl:hidden';

/**
 * Says which occurrence of which recurring payment a row pays. It wraps rather than truncate, and the day stays whole.
 */
function RecurringMarker({ name, day, className }: { name: string; day: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full min-w-0 items-start gap-1 text-caption whitespace-normal text-muted-foreground',
        className,
      )}
    >
      <Repeat aria-hidden className="mt-0.5 size-3 shrink-0" />
      <span className="min-w-0 wrap-anywhere">
        Recurring: {name},{' '}
        <time dateTime={day} className="whitespace-nowrap">
          {formatDate(day)}
        </time>
      </span>
    </span>
  );
}

/**
 * One row for the members of a group: its name, the count and net of the whole group, and the days it covers. It opens
 * the group's own list, by its name's link or by a click anywhere on the row. It has no checkbox: bulk actions work on
 * single transactions.
 */
function GroupRow({
  group,
  baseCurrencyCode,
  selectable,
  hasActions,
}: {
  group: TransactionGroupDto;
  /** The currency of the net; without one it cannot be shown. */
  baseCurrencyCode: string | null;
  selectable: boolean;
  hasActions: boolean;
}) {
  const navigate = useNavigate();
  const at = selectable ? 1 : 0;
  const search = { groupId: group.id };
  const dates = groupDatesText(group);
  return (
    <TableRow
      className={cn(LIST_ROW, selectable && LIST_ROW_SELECTABLE, 'cursor-pointer')}
      onClick={(event) => {
        // The link navigates on its own, and keeps its open-in-a-new-tab clicks.
        if (!(event.target as Element).closest('a')) void navigate({ to: '/transactions', search });
      }}
    >
      {selectable && <TableCell className={cn(LIST_CELL, LIST_PLACE.check)} />}
      <TableCell
        className={cn(
          LIST_CELL,
          'whitespace-normal text-muted-foreground tabular-nums @max-3xl:text-caption',
          LIST_PLACE.date[at],
        )}
      >
        {dates}
      </TableCell>
      {/* The row has no single account or category, so the name takes their columns too. */}
      <TableCell colSpan={3} className={cn(LIST_CELL, 'min-w-0', LIST_PLACE.description[at])} title={group.name}>
        {/* The link's `after:` is a 44px tap area on touch that does not make the row taller. */}
        <Link
          to="/transactions"
          search={search}
          className="relative flex w-fit max-w-full items-center gap-2 font-medium hover:underline after:absolute after:top-1/2 after:left-1/2 after:h-6 after:w-full after:min-w-6 after:-translate-x-1/2 after:-translate-y-1/2 pointer-coarse:after:h-11 pointer-coarse:after:min-w-11"
        >
          <Folder aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="sr-only">Group: </span>
          <span className="truncate @max-3xl:line-clamp-2 @max-3xl:whitespace-normal @max-3xl:wrap-anywhere">
            {group.name}
          </span>
        </Link>
        <span className="block truncate text-caption text-muted-foreground">{groupCountText(group.summary.count)}</span>
      </TableCell>
      <TableCell
        className={cn(
          LIST_CELL,
          'text-right [--amount-box:10rem] @max-3xl:[--amount-box:7.5rem]',
          LIST_PLACE.amount[at],
        )}
      >
        <GroupNet group={group} currency={baseCurrencyCode} />
      </TableCell>
      {hasActions && (
        // As wide as the "…" button of the other rows, so the amounts of the list layout stay in one column.
        <TableCell className={cn(LIST_CELL, 'py-1', LIST_PLACE.actions[at])}>
          <span className="ml-auto flex size-9 items-center justify-center text-muted-foreground">
            <ChevronRight aria-hidden className="size-4" />
          </span>
        </TableCell>
      )}
    </TableRow>
  );
}

interface Props {
  accounts: AccountDto[];
  categories: CategoryDto[];
  /** Names the tag ids of each row. */
  tags?: TagDto[];
  /** Names the payee of each row. */
  payees?: PayeeDto[];
  /** Names the recurring payment on each row that pays one of its occurrences. */
  recurringPayments?: RecurringPaymentDto[];
  /** Names the group of each row that is in one. */
  groups?: TransactionGroupDto[];
  /** Shows the members of each of `groups` as one group row. */
  showGroupRows?: boolean;
  /** The currency of a group row's net. */
  baseCurrencyCode?: string | null;
  initialPage: TransactionPageDto;
  /** The filters `initialPage` was loaded with; further pages are loaded with the same ones. */
  filters?: TransactionFilters;
  /**
   * Each handler adds its action to every row. For a transfer leg, `legs` holds every leg of that transfer that is
   * loaded in the table, the picked one included.
   */
  onEdit?: (transaction: TransactionDto, legs: TransactionDto[]) => void;
  onTrash?: (transaction: TransactionDto) => void;
  /** Adds "Find transfer pair…" to the rows that are not transfer legs. */
  onFindPair?: (transaction: TransactionDto) => void;
  /** Adds "Unlink" to the rows that are transfer legs. */
  onUnlink?: (transaction: TransactionDto) => void;
  /** Adds "Add to group…" to the rows that are transfer legs; other rows join a group through the bulk bar. */
  onAddToGroup?: (transaction: TransactionDto) => void;
  /** Adds "Remove from group" to the transfer legs that are in a group. */
  onRemoveFromGroup?: (groupId: string, transaction: TransactionDto) => void;
  onRestore?: (transaction: TransactionDto) => void;
  /**
   * Adds "Delete permanently" to the rows that are transfer legs. `legs` holds every leg of that transfer that is
   * loaded in the table, the picked one included.
   */
  onDeleteTransfer?: (transaction: TransactionDto, legs: TransactionDto[]) => void;
  emptyText?: string;
  /** Adds a checkbox column; the owner keeps the selected ids. */
  selection?: {
    selected: ReadonlySet<string>;
    onToggle: (id: string) => void;
    onToggleAll: (ids: string[], checked: boolean) => void;
  };
  /** Fetches the next page; injectable so the component can be tested without a server. */
  loadPage?: (input: TransactionFilters & { cursor: string }) => Promise<TransactionPageDto>;
  /** Called with every row loaded so far, again after each "Load more", so the page can total the ticked rows. */
  onItemsChange?: (items: TransactionDto[]) => void;
}

export function TransactionsTable({
  accounts,
  categories,
  tags = [],
  payees = [],
  recurringPayments = [],
  groups = [],
  showGroupRows = false,
  baseCurrencyCode = null,
  initialPage,
  filters = {},
  onEdit,
  onTrash,
  onFindPair,
  onUnlink,
  onAddToGroup,
  onRemoveFromGroup,
  onRestore,
  onDeleteTransfer,
  emptyText = 'No transactions yet.',
  selection,
  loadPage = (data) => listTransactionsFn({ data }),
  onItemsChange,
}: Props) {
  const amountsHidden = useAmountsHidden();
  const [items, setItems] = useState(initialPage.items);
  const [nextCursor, setNextCursor] = useState(initialPage.nextCursor);
  const [loading, setLoading] = useState(false);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
  const categoryNames = new Map(categories.map((category) => [category.id, categoryPath(category.id, categories)]));
  const payeeNames = new Map(payees.map((payee) => [payee.id, payee.name]));
  const tagNames = new Map(tags.map((tag) => [tag.id, tag.name]));
  const groupNames = new Map(groups.map((group) => [group.id, group.name]));
  const recurringNames = new Map(recurringPayments.map((payment) => [payment.id, payment.name]));
  const groupItems = displayItems(items, showGroupRows ? groups : []).filter((item) => item.kind === 'group');
  // A group row stands where its newest member would; the other members have no row.
  const groupRowAt = new Map(groupItems.map((item) => [item.members[0]!.id, item.group]));
  const inGroupRow = new Set(groupItems.flatMap((item) => item.members.map((member) => member.id)));
  const selectable = items.filter((t) => !t.transferId && !inGroupRow.has(t.id));
  useEffect(() => onItemsChange?.(items), [items, onItemsChange]);
  const hasActions = Boolean(
    onEdit || onTrash || onFindPair || onUnlink || onAddToGroup || onRemoveFromGroup || onRestore || onDeleteTransfer,
  );
  const at = selection ? 1 : 0;

  async function loadMore() {
    if (!nextCursor) return;
    setLoading(true);
    try {
      const page = await loadPage({ ...filters, cursor: nextCursor });
      setItems((current) => [...current, ...page.items]);
      setNextCursor(page.nextCursor);
    } finally {
      setLoading(false);
    }
  }

  if (items.length === 0) return <p className="py-6 text-muted-foreground">{emptyText}</p>;

  return (
    <div className="@container">
      <Table aria-label="Transactions" className="table-fixed @max-3xl:block">
        <TableHeader className={LIST_HIDDEN}>
          <TableRow className="hover:bg-transparent">
            {selection && (
              <TableHead scope="col" className="w-11">
                <Checkbox
                  aria-label="Select all transactions on this page"
                  checked={selectable.length > 0 && selectable.every((t) => selection.selected.has(t.id))}
                  onCheckedChange={(checked) =>
                    selection.onToggleAll(
                      selectable.map((t) => t.id),
                      checked === true,
                    )
                  }
                />
              </TableHead>
            )}
            <TableHead scope="col" className="w-28">
              Date
            </TableHead>
            <TableHead scope="col">Description</TableHead>
            <TableHead scope="col" className="w-[17%]">
              Account
            </TableHead>
            {/* From a 96rem table Category shares the free width with Description, so long names show in full. */}
            <TableHead scope="col" className="w-[17%] @min-[96rem]:w-auto">
              Category
            </TableHead>
            <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
              Amount
            </TableHead>
            {hasActions && (
              <TableHead scope="col" className="w-22">
                <span className="sr-only">Actions</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody className="@max-3xl:block">
          {items.map((transaction) => {
            const group = groupRowAt.get(transaction.id);
            if (group)
              return (
                <GroupRow
                  key={group.id}
                  group={group}
                  baseCurrencyCode={baseCurrencyCode}
                  selectable={Boolean(selection)}
                  hasActions={hasActions}
                />
              );
            if (inGroupRow.has(transaction.id)) return null;
            const account = accountNames.get(transaction.accountId) ?? transaction.accountId;
            const payee = transaction.payeeId ? payeeNames.get(transaction.payeeId) : undefined;
            const category =
              transaction.splits.length > 0
                ? `Split: ${transaction.splits.map((s) => (s.categoryId && categoryNames.get(s.categoryId)) || 'No category').join(', ')}`
                : (transaction.categoryId && categoryNames.get(transaction.categoryId)) || '';
            const tagText = transaction.tagIds
              .map((tagId) => tagNames.get(tagId))
              .filter(Boolean)
              .join(', ');
            // The payee leads when there is one; the note follows it on a second, quieter line.
            const title = payee ?? transaction.note ?? '';
            const detail = [payee ? transaction.note : null, tagText ? `Tags: ${tagText}` : null]
              .filter(Boolean)
              .join(' · ');
            const legs = transaction.transferId
              ? items.filter((item) => item.transferId === transaction.transferId)
              : [transaction];
            // A leg's actions act on the whole transfer, so their names describe the transfer.
            const name = transaction.transferId
              ? transferName(legs, (id) => accountNames.get(id) ?? id, { amountsHidden })
              : `transaction ${label(transaction)}`;
            const recurring =
              transaction.recurringId && transaction.occurrenceDate
                ? {
                    name: recurringNames.get(transaction.recurringId) ?? 'Recurring payment',
                    day: transaction.occurrenceDate,
                  }
                : null;
            // The group's name stays out of the row while the list is already that group's.
            const groupName =
              transaction.groupId && transaction.groupId !== filters.groupId
                ? (groupNames.get(transaction.groupId) ?? 'Group')
                : null;
            const actions: RowAction[] = [];
            if (onFindPair && !transaction.transferId)
              actions.push({
                label: 'Find transfer pair…',
                icon: ArrowLeftRight,
                onSelect: () => onFindPair(transaction),
              });
            if (onAddToGroup && transaction.transferId)
              actions.push({ label: 'Add to group…', icon: FolderPlus, onSelect: () => onAddToGroup(transaction) });
            const { groupId } = transaction;
            if (onRemoveFromGroup && transaction.transferId && groupId)
              actions.push({
                label: 'Remove from group',
                icon: FolderMinus,
                onSelect: () => onRemoveFromGroup(groupId, transaction),
              });
            if (onUnlink && transaction.transferId)
              actions.push({ label: 'Unlink', icon: Unlink, onSelect: () => onUnlink(transaction) });
            if (onTrash)
              actions.push({
                label: 'Move to trash',
                icon: Trash2,
                destructive: true,
                onSelect: () => onTrash(transaction),
              });
            if (onDeleteTransfer && transaction.transferId)
              actions.push({
                label: 'Delete permanently',
                icon: Trash2,
                destructive: true,
                onSelect: () => onDeleteTransfer(transaction, legs),
              });
            return (
              <TableRow
                key={transaction.id}
                data-state={selection?.selected.has(transaction.id) ? 'selected' : undefined}
                className={cn(LIST_ROW, selection && LIST_ROW_SELECTABLE)}
              >
                {selection && (
                  <TableCell className={cn(LIST_CELL, LIST_PLACE.check)}>
                    {/* Transfer legs only change together, so bulk actions never include them. */}
                    {!transaction.transferId && (
                      <Checkbox
                        aria-label={`Select transaction ${label(transaction)}`}
                        checked={selection.selected.has(transaction.id)}
                        onCheckedChange={() => selection.onToggle(transaction.id)}
                      />
                    )}
                  </TableCell>
                )}
                <TableCell
                  className={cn(
                    LIST_CELL,
                    'text-muted-foreground tabular-nums @max-3xl:truncate @max-3xl:text-caption',
                    LIST_PLACE.date[at],
                  )}
                >
                  <time dateTime={transaction.time}>{formatDate(transaction.time)}</time>
                  {/* In the list layout the account shares the date's line. */}
                  <span className="hidden @max-3xl:inline"> · {account}</span>
                </TableCell>
                <TableCell
                  className={cn(LIST_CELL, 'min-w-0 @max-3xl:min-h-5', LIST_PLACE.description[at])}
                  title={[title, detail].filter(Boolean).join(' · ') || undefined}
                >
                  {/* In the narrow list column the markers wrap under the title instead of being clipped. */}
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2">
                    <span className="max-w-full min-w-0 truncate">
                      {transaction.transferId && <span className="text-muted-foreground">Transfer </span>}
                      <span className="font-medium">{title}</span>
                    </span>
                    {/* Markers carry text, never colour alone: the badge shows it, the icon has it for assistive technology. */}
                    {(transaction.isPlanned ||
                      transaction.refund ||
                      transaction.excludeFromStats ||
                      recurring ||
                      groupName) && (
                      <span className="flex max-w-full shrink-0 flex-wrap items-center gap-x-2">
                        {transaction.isPlanned && (
                          <Badge variant="outline">
                            <Clock aria-hidden />
                            Planned
                          </Badge>
                        )}
                        {transaction.refund && <RefundMarker role={transaction.refund.role} />}
                        {transaction.excludeFromStats && (
                          <span className="inline-flex text-muted-foreground" title="Excluded from statistics">
                            <EyeOff aria-hidden className="size-4" />
                            <span className="sr-only">Excluded from statistics</span>
                          </span>
                        )}
                        {groupName && (
                          // The name takes the badge's spare width and truncates, so the title keeps its room; the link's `after:` is a
                          // 44px tap area on touch that does not make the row taller.
                          <Badge
                            variant="outline"
                            className="relative max-w-40 min-w-0 justify-start overflow-visible after:absolute after:top-1/2 after:left-1/2 after:h-6 after:w-full after:min-w-6 after:-translate-x-1/2 after:-translate-y-1/2 pointer-coarse:after:h-11 pointer-coarse:after:min-w-11"
                            asChild
                          >
                            <Link
                              to="/transactions"
                              search={{ groupId: transaction.groupId ?? undefined }}
                              title={groupName}
                            >
                              <Folder aria-hidden className="shrink-0" />
                              <span className="sr-only">Group: </span>
                              <span className="truncate">{groupName}</span>
                            </Link>
                          </Badge>
                        )}
                        {recurring && <RecurringMarker {...recurring} className={LIST_HIDDEN} />}
                      </span>
                    )}
                  </div>
                  {detail && <span className="block truncate text-caption text-muted-foreground">{detail}</span>}
                </TableCell>
                <TableCell className={cn('truncate', LIST_HIDDEN)} title={account}>
                  {account}
                </TableCell>
                <TableCell className={cn('truncate', LIST_HIDDEN)} title={category || undefined}>
                  {category}
                </TableCell>
                {/*
                  The API stores amounts as positive decimals; the type carries the direction. In the table the amount
                  stays on one line in its 10rem box; in the list it may break into its second line.
                */}
                <TableCell
                  className={cn(
                    LIST_CELL,
                    'text-right [--amount-box:10rem] @max-3xl:[--amount-box:7.5rem]',
                    LIST_PLACE.amount[at],
                  )}
                >
                  <Money
                    amount={transaction.amount}
                    currency={transaction.currencyCode}
                    flow={transaction.type === 'expense' ? 'out' : 'in'}
                    fit="var(--amount-box)"
                    wrap
                    className="font-medium @3xl:whitespace-nowrap"
                  />
                  {transaction.originalAmount && transaction.originalCurrencyCode && (
                    <span className="block text-caption text-muted-foreground">
                      <span className="sr-only">Original amount: </span>
                      <Money
                        amount={transaction.originalAmount}
                        currency={transaction.originalCurrencyCode}
                        fit="var(--amount-box)"
                      />
                    </span>
                  )}
                </TableCell>
                {hasActions && (
                  <TableCell className={cn(LIST_CELL, 'py-1', LIST_PLACE.actions[at])}>
                    <RowActions
                      name={name}
                      primary={
                        onRestore
                          ? { label: 'Restore', icon: RotateCcw, onSelect: () => onRestore(transaction) }
                          : onEdit
                            ? { label: 'Edit', icon: Pencil, onSelect: () => onEdit(transaction, legs) }
                            : undefined
                      }
                      items={actions}
                      collapse
                    />
                  </TableCell>
                )}
                {/* The list layout's marker; the table shows it in the description cell. */}
                {recurring && (
                  <TableCell className={cn(LIST_CELL, 'hidden @max-3xl:block', LIST_PLACE.recurring[at])}>
                    <RecurringMarker {...recurring} />
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {nextCursor && (
        <div className="mt-4 flex justify-center">
          <Button variant="outline" onClick={loadMore} disabled={loading}>
            {loading ? 'Loading…' : 'Load more'}
          </Button>
        </div>
      )}
    </div>
  );
}
