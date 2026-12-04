import { ArrowLeftRight, Tag } from 'lucide-react';
import type { ReactNode } from 'react';
import { AccountAvatar } from '~/components/account-avatar';
import { categoryName } from '~/components/analytics-cards';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { WidgetEmpty } from '~/components/dashboard/widget-empty';
import { AMOUNT_COLUMN, Money } from '~/components/money';
import { Avatar, AvatarFallback } from '~/components/ui/avatar';
import { Badge } from '~/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { formatDate } from '~/lib/format';
import { latestItems, type LatestItem } from '~/lib/latest-transactions';

import type { AccountDto, CategoryDto, PayeeDto, TagDto, TransactionDto } from '@mt/shared';

/** How many lines the widget lists. A transfer is one line, so the loader passes it twice as many transactions. */
export const LATEST_COUNT = 5;

/**
 * Below a 24rem table the amount and the date move to a third line, which has the row's whole width. Literal class
 * names, so Tailwind finds them.
 */
const NARROW_ROW = '@max-[24rem]:block @max-[24rem]:px-2 @max-[24rem]:py-2';
const NARROW_TEXT = '@max-[24rem]:block @max-[24rem]:p-0';

/**
 * A line's text beside its avatar: the title, with tag badges after it, and a caption under it. The line is a
 * container (`line`), so the badges take only the room its width leaves the title. Beside named badges the title keeps
 * at least 7.5rem (about 15 characters); below an 18rem line one count badge of about 2.5rem takes their place, so the
 * title keeps the rest. A title longer than its room is cut short with "…".
 */
function Described({
  avatar,
  title,
  badges,
  caption,
}: {
  avatar: ReactNode;
  title: string;
  badges?: ReactNode;
  caption: ReactNode;
}) {
  return (
    <span className="@container/line grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-x-3">
      <span className="row-span-2">{avatar}</span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="min-w-0 truncate font-medium" title={title}>
          {title}
        </span>
        {badges}
      </span>
      <span className="truncate text-caption text-muted-foreground">{caption}</span>
    </span>
  );
}

/** A tag's badge, its name cut short with "…" past `className`'s max width; its `title` has the whole name. */
function TagBadge({ name, className }: { name: string; className: string }) {
  return (
    <Badge variant="outline" className={`py-0 ${className}`} title={name}>
      <span className="min-w-0 truncate">{name}</span>
    </Badge>
  );
}

/** "+N" for the tags not shown by name; its `title` lists them. */
function MoreTags({ names }: { names: string[] }) {
  if (names.length === 0) return null;
  return (
    <Badge variant="outline" className="py-0" title={names.join(', ')}>
      +{names.length}
    </Badge>
  );
}

/**
 * A line's tags, in as many badges as its width leaves room for beside the title (the widths are the line's, avatar
 * included):
 *
 * - from 26rem: the first two by name, each at most 6rem, then "+N" for the others;
 * - from 18rem: the first by name, at most 5rem, then "+N";
 * - below 18rem: one badge with a tag icon and how many tags there are.
 *
 * Only one of the three shows at a time, so a screen reader reads that one.
 */
function TagBadges({ names }: { names: string[] }) {
  if (names.length === 0) return null;
  return (
    <>
      <span data-tags="wide" className="hidden shrink-0 items-center gap-1.5 @min-[26rem]/line:flex">
        {names.slice(0, 2).map((name) => (
          <TagBadge key={name} name={name} className="max-w-24" />
        ))}
        <MoreTags names={names.slice(2)} />
      </span>
      <span
        data-tags="medium"
        className="hidden shrink-0 items-center gap-1.5 @min-[18rem]/line:flex @min-[26rem]/line:hidden"
      >
        <TagBadge name={names[0]!} className="max-w-20" />
        <MoreTags names={names.slice(1)} />
      </span>
      <span data-tags="narrow" className="flex shrink-0 @min-[18rem]/line:hidden">
        <Badge variant="outline" className="py-0 tabular-nums" title={names.join(', ')}>
          <Tag aria-hidden="true" />
          {names.length}
          <span className="sr-only">{names.length === 1 ? ' tag' : ' tags'}</span>
        </Badge>
      </span>
    </>
  );
}

/**
 * The amount and the date of a line. The amount's box is as wide as its column (11rem less the cell's padding), or,
 * on the narrow layout's third line, as wide as the line less the date, so hiding amounts moves nothing.
 */
function AmountCell({ children, time }: { children: ReactNode; time: string }) {
  return (
    <TableCell className="text-right @max-[24rem]:mt-1 @max-[24rem]:flex @max-[24rem]:flex-row-reverse @max-[24rem]:items-baseline @max-[24rem]:justify-between @max-[24rem]:gap-2 @max-[24rem]:p-0">
      <span className="@container block @max-[24rem]:min-w-0 @max-[24rem]:flex-1">{children}</span>
      <time dateTime={time} className="block text-caption text-muted-foreground @max-[24rem]:shrink-0">
        {formatDate(time)}
      </time>
    </TableCell>
  );
}

/**
 * Latest transactions: the newest lines of the ledger, each with an avatar, its name, tags, amount and date. The two
 * legs of a transfer make one line, with the amount sent.
 */
export function LatestTransactionsWidget({
  recent,
  accounts,
  categories,
  tags,
  payees,
}: {
  recent: TransactionDto[];
  accounts: AccountDto[];
  categories: CategoryDto[];
  tags: TagDto[];
  payees: PayeeDto[];
}) {
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
  const payeeNames = new Map(payees.map((payee) => [payee.id, payee.name]));
  const tagNames = new Map(tags.map((tag) => [tag.id, tag.name]));
  const category = categoryName(categories);
  const accountName = (id: string) => accountNames.get(id) ?? 'Unknown account';
  const items = latestItems(recent, LATEST_COUNT);

  const transactionLine = (t: TransactionDto) => {
    const payee = t.payeeId ? payeeNames.get(t.payeeId) : undefined;
    const title = payee ?? (t.categoryId ? category(t.categoryId) : null) ?? t.note ?? 'Transaction';
    const caption = payee && t.categoryId ? category(t.categoryId) : accountName(t.accountId);
    const tagList = t.tagIds.flatMap((id) => tagNames.get(id) ?? []);
    return (
      <TableRow key={t.id} className={NARROW_ROW}>
        <TableCell className={NARROW_TEXT}>
          <Described
            avatar={<AccountAvatar id={t.payeeId ?? t.categoryId ?? t.id} name={title} className="size-8" />}
            title={title}
            badges={<TagBadges names={tagList} />}
            caption={caption}
          />
        </TableCell>
        <AmountCell time={t.time}>
          <Money amount={t.amount} currency={t.currencyCode} flow={t.type === 'income' ? 'in' : 'out'} fit="100cqi" />
        </AmountCell>
      </TableRow>
    );
  };

  const transferLine = (item: Extract<LatestItem, { kind: 'transfer' }>) => {
    const leg = (item.from ?? item.to)!;
    const caption =
      item.from && item.to ? (
        <>
          {accountName(item.from.accountId)} <span aria-hidden="true">→</span>
          <span className="sr-only">to</span> {accountName(item.to.accountId)}
        </>
      ) : item.from ? (
        `from ${accountName(item.from.accountId)}`
      ) : (
        `to ${accountName(leg.accountId)}`
      );
    return (
      <TableRow key={item.id} className={NARROW_ROW}>
        <TableCell className={NARROW_TEXT}>
          <Described
            avatar={
              <Avatar aria-hidden="true" className="size-8">
                <AvatarFallback>
                  <ArrowLeftRight aria-hidden="true" className="size-4" />
                </AvatarFallback>
              </Avatar>
            }
            title="Transfer"
            caption={caption}
          />
        </TableCell>
        {/* A transfer is neither income nor an expense, so its amount is plain. */}
        <AmountCell time={item.time}>
          <Money amount={leg.amount} currency={leg.currencyCode} fit="100cqi" />
        </AmountCell>
      </TableRow>
    );
  };

  return (
    <WidgetCard
      id="latest-transactions"
      title="Latest transactions"
      action={<WidgetLink to="/transactions" label="Open transactions" />}
    >
      {items.length === 0 ? (
        <WidgetEmpty>No transactions yet.</WidgetEmpty>
      ) : (
        <div className="@container grid gap-2">
          {/* The month switcher sets the other widgets' month; this list is the newest whatever the month. */}
          <p className="text-sm text-muted-foreground">Most recent, all months</p>
          {/*
            Two columns of fixed widths (table-fixed): the line's text takes the free width and the amount 11rem, room
            for 11 digits at the 12px floor of `fit`. The column names are for screen readers only.
          */}
          <Table aria-label="Newest transactions" className="table-fixed @max-[24rem]:block">
            <TableHeader className="sr-only">
              <TableRow>
                <TableHead scope="col">Transaction</TableHead>
                <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                  Amount
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="@max-[24rem]:block">
              {items.map((item) => (item.kind === 'transfer' ? transferLine(item) : transactionLine(item.transaction)))}
            </TableBody>
          </Table>
        </div>
      )}
    </WidgetCard>
  );
}
