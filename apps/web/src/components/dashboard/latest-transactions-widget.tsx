import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowLeftRight, Folder, Tag } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { AccountAvatar } from '~/components/account-avatar';
import { categoryName } from '~/components/analytics-cards';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { WidgetEmpty } from '~/components/dashboard/widget-empty';
import { Money } from '~/components/money';
import { RefundMarker } from '~/components/refund-marker';
import { Avatar, AvatarFallback } from '~/components/ui/avatar';
import { Badge } from '~/components/ui/badge';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '~/components/ui/popover';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import type { TransferItem } from '~/lib/display-items';
import { formatDate } from '~/lib/format';
import { latestItems } from '~/lib/latest-transactions';
import { groupCountText, groupDatesText } from '~/lib/transaction-groups';
import { cn } from '~/lib/utils';

import type { AccountDto, CategoryDto, PayeeDto, TagDto, TransactionDto, TransactionGroupDto } from '@mt/shared';

/**
 * How many lines the widget lists from three dashboard columns, where it sits in the first row beside Net worth and
 * Cash flow; below that it shows `LATEST_NARROW_COUNT`. A transfer and a group are one line each, however many
 * transactions they hold.
 */
export const LATEST_COUNT = 6;
export const LATEST_NARROW_COUNT = 5;

/**
 * Below a 24rem table the amount moves to a third line, which has the row's whole width. Literal class names, so
 * Tailwind finds them.
 */
const NARROW_ROW = '@max-[24rem]:block @max-[24rem]:px-2 @max-[24rem]:py-2';
const NARROW_TEXT = '@max-[24rem]:block @max-[24rem]:p-0';
/**
 * The lines past `LATEST_NARROW_COUNT`: rendered always, shown from three dashboard columns only, in the table and in
 * the narrow layout.
 */
const WIDE_ONLY_ROW = 'hidden @max-[24rem]:hidden @6xl/dashboard:table-row @6xl/dashboard:@max-[24rem]:block';

/**
 * A line's text beside its avatar: the title, with its tag group after it, and a caption under it, the label and then
 * the date ("Groceries · 2 Dec 2026"): the label is cut short with "…" and shown whole on hover, the date never. The
 * line is a container (`line`), so the tags take only the room its width leaves the title. Beside named badges the
 * title keeps at least 7.5rem (about 15 characters); below an 18rem line one count badge of about 2.5rem takes their
 * place, so the title keeps the rest. A title longer than its room is cut short with "…". A marker leads the caption
 * line and keeps its width; with less than 9rem left beside it, the caption goes to a line of its own.
 */
function Described({
  avatar,
  title,
  badges,
  marker,
  caption,
  captionText,
  time,
}: {
  avatar: ReactNode;
  title: string;
  badges?: ReactNode;
  marker?: ReactNode;
  caption: ReactNode;
  /** The caption as plain text, shown whole on hover when "…" cuts it. */
  captionText: string;
  time: string;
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
      <span
        data-caption=""
        className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-caption text-muted-foreground"
      >
        {marker}
        <span className={cn('flex min-w-0', Boolean(marker) && 'min-w-36 flex-1 basis-0')}>
          <span className="min-w-0 truncate" title={captionText}>
            {caption}
          </span>
          <span className="shrink-0">
            {'\u00a0· '}
            <time dateTime={time}>{formatDate(time)}</time>
          </span>
        </span>
      </span>
    </span>
  );
}

/** A tag group's badges take the hover fill together, so the group reads as one control. */
const TAG_HOVER = 'py-0 group-hover/tags:bg-accent group-hover/tags:text-accent-foreground';

/** A tag's badge, its name cut short with "…" past `className`'s max width; the popover shows it whole. */
function TagBadge({ name, className }: { name: string; className: string }) {
  return (
    <Badge variant="outline" className={cn(TAG_HOVER, className)}>
      <span className="min-w-0 truncate">{name}</span>
    </Badge>
  );
}

/** "+N" for the tags not shown by name, read as "+N more tags". */
function MoreTags({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <>
      <span className="sr-only">, </span>
      <Badge variant="outline" className={TAG_HOVER}>
        +{count}
        <span className="sr-only">{count === 1 ? ' more tag' : ' more tags'}</span>
      </Badge>
    </>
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
 * Only one of the three shows at a time, so it alone names the button around them ("household, work, +2 more tags",
 * "3 tags"): the name is the visible text (WCAG 2.5.3).
 */
function TagBadges({ names }: { names: string[] }) {
  return (
    <>
      <span data-tags="wide" className="hidden items-center gap-1.5 @min-[26rem]/line:flex">
        {names.slice(0, 2).map((name, i) => (
          <Fragment key={name}>
            {i > 0 && <span className="sr-only">, </span>}
            <TagBadge name={name} className="max-w-24" />
          </Fragment>
        ))}
        <MoreTags count={Math.max(0, names.length - 2)} />
      </span>
      <span data-tags="medium" className="hidden items-center gap-1.5 @min-[18rem]/line:flex @min-[26rem]/line:hidden">
        <TagBadge name={names[0]!} className="max-w-20" />
        <MoreTags count={names.length - 1} />
      </span>
      <span data-tags="narrow" className="flex @min-[18rem]/line:hidden">
        <Badge variant="outline" className={cn(TAG_HOVER, 'tabular-nums')}>
          <Tag aria-hidden="true" />
          {names.length}
          <span className="sr-only">{names.length === 1 ? ' tag' : ' tags'}</span>
        </Badge>
      </span>
    </>
  );
}

/**
 * A line's whole tag group as one button, which opens a popover listing every tag in full, so a name cut short by "…"
 * is reachable by keyboard and touch as well as by mouse. One Tab stop per line. The button's hit area is centred on
 * its badges (`after:`), at least 24px square with a mouse and 44px on a touch screen, without making the row taller.
 */
function TagGroup({ names, title }: { names: string[]; title: string }) {
  if (names.length === 0) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="group/tags relative inline-flex shrink-0 cursor-pointer rounded-full outline-none after:absolute after:top-1/2 after:left-1/2 after:h-6 after:w-full after:min-w-6 after:-translate-x-1/2 after:-translate-y-1/2 focus-visible:ring-[3px] focus-visible:ring-ring pointer-coarse:after:h-11 pointer-coarse:after:min-w-11"
        >
          <TagBadges names={names} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={8}
        aria-label={`Tags of ${title}`}
        className="grid w-auto max-w-[min(20rem,calc(100vw-2rem))] gap-2 p-3"
      >
        <PopoverTitle className="text-sm">Tags</PopoverTitle>
        <ul className="flex flex-wrap gap-1.5">
          {names.map((name) => (
            <li key={name} className="flex min-w-0">
              <Badge variant="outline" className="h-auto min-w-0 shrink whitespace-normal wrap-anywhere">
                {name}
              </Badge>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The amount of a line, top-aligned beside both its lines. Its box is 7.5rem (the 8.5rem column less the cell's
 * padding) and two lines high, so an amount too long for it at 12px breaks after its currency code into the second
 * line without making the row taller. On the narrow layout's third line the box is the line's whole width, where 12
 * digits fit on one line. The box never depends on the amount, so hiding amounts moves nothing.
 */
function AmountCell({ children }: { children: ReactNode }) {
  return (
    <TableCell className="text-right align-top @max-[24rem]:mt-1 @max-[24rem]:block @max-[24rem]:p-0">
      <span className="@container block min-h-10 @max-[24rem]:min-h-0">{children}</span>
    </TableCell>
  );
}

/**
 * Latest transactions: the newest lines of the ledger, each with an avatar, its name, tags, amount and date. The two
 * legs of a transfer make one line, with the amount sent. The members of a transaction group make one line, with the
 * count, dates and net of the whole group, which opens the group's transactions.
 */
export function LatestTransactionsWidget({
  recent,
  groups,
  currency,
  accounts,
  categories,
  tags,
  payees,
}: {
  recent: TransactionDto[];
  groups: TransactionGroupDto[];
  /** The base currency, which a group's net is in. */
  currency: string;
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
  const items = latestItems(recent, groups, LATEST_COUNT);
  const navigate = useNavigate();
  const rowClass = (index: number) => cn(NARROW_ROW, index >= LATEST_NARROW_COUNT && WIDE_ONLY_ROW);

  const transactionLine = (t: TransactionDto, index: number) => {
    const payee = t.payeeId ? payeeNames.get(t.payeeId) : undefined;
    const title = payee ?? (t.categoryId ? category(t.categoryId) : null) ?? t.note ?? 'Transaction';
    const caption = payee && t.categoryId ? category(t.categoryId) : accountName(t.accountId);
    const tagList = t.tagIds.flatMap((id) => tagNames.get(id) ?? []);
    return (
      <TableRow key={t.id} className={rowClass(index)}>
        <TableCell className={NARROW_TEXT}>
          <Described
            avatar={<AccountAvatar id={t.payeeId ?? t.categoryId ?? t.id} name={title} className="size-8" />}
            title={title}
            badges={<TagGroup names={tagList} title={title} />}
            marker={t.refund && <RefundMarker role={t.refund.role} className="py-0" />}
            caption={caption}
            captionText={caption}
            time={t.time}
          />
        </TableCell>
        <AmountCell>
          <Money
            amount={t.amount}
            currency={t.currencyCode}
            flow={t.type === 'income' ? 'in' : 'out'}
            fit="100cqi"
            wrap
          />
        </AmountCell>
      </TableRow>
    );
  };

  const groupLine = (group: TransactionGroupDto, index: number) => {
    const search = { groupId: group.id };
    return (
      <TableRow
        key={group.id}
        className={cn(rowClass(index), 'cursor-pointer')}
        onClick={(event) => {
          // The link navigates on its own, and keeps its open-in-a-new-tab clicks.
          if (!(event.target as Element).closest('a')) void navigate({ to: '/transactions', search });
        }}
      >
        <TableCell className={NARROW_TEXT}>
          <span className="grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-x-3">
            <Avatar aria-hidden="true" className="row-span-2 size-8">
              <AvatarFallback>
                <Folder aria-hidden="true" className="size-4" />
              </AvatarFallback>
            </Avatar>
            {/* The link's `after:` is a 44px tap area on touch that does not make the row taller. */}
            <Link
              to="/transactions"
              search={search}
              className="relative flex w-fit max-w-full min-w-0 font-medium hover:underline after:absolute after:top-1/2 after:left-1/2 after:h-6 after:w-full after:min-w-6 after:-translate-x-1/2 after:-translate-y-1/2 pointer-coarse:after:h-11 pointer-coarse:after:min-w-11"
            >
              <span className="sr-only">Group: </span>
              <span className="truncate" title={group.name}>
                {group.name}
              </span>
            </Link>
            {/* A narrow line has no room for both, so the dates move to a second line, whole. */}
            <span data-caption="" className="whitespace-normal text-caption text-muted-foreground">
              {groupCountText(group.summary.count)} · <span className="inline-block">{groupDatesText(group)}</span>
            </span>
          </span>
        </TableCell>
        <AmountCell>
          <Money amount={group.summary.net} currency={currency} change fit="100cqi" wrap />
        </AmountCell>
      </TableRow>
    );
  };

  const transferLine = (item: TransferItem, index: number) => {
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
    const captionText =
      item.from && item.to
        ? `${accountName(item.from.accountId)} → ${accountName(item.to.accountId)}`
        : item.from
          ? `from ${accountName(item.from.accountId)}`
          : `to ${accountName(leg.accountId)}`;
    return (
      <TableRow key={item.id} className={rowClass(index)}>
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
            captionText={captionText}
            time={item.time}
          />
        </TableCell>
        {/* A transfer is neither income nor an expense, so its amount is plain. */}
        <AmountCell>
          <Money amount={leg.amount} currency={leg.currencyCode} fit="100cqi" wrap />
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
        // The table's wrapper does not clip (`overflow-visible`): the first row's tag target reaches 44px on a touch
        // screen by overlapping the gap above the table. The table never scrolls sideways (table-fixed, every text cut
        // short with "…"), so it needs no scroll box.
        <div className="@container grid gap-2 [&>[data-slot=table-container]]:overflow-visible">
          {/* The month switcher sets the other widgets' month; this list is the newest whatever the month. */}
          <p className="text-sm text-muted-foreground">Most recent, all months</p>
          {/*
            Two columns of fixed widths (table-fixed): the line's text takes the free width and the amount 8.5rem, the
            Transactions page's box, room for 11 digits at the 12px floor of `fit` on two lines. The column names are
            for screen readers only, so their row is out of the table's layout and the widths come from `colgroup`.
          */}
          <Table aria-label="Newest transactions" className="table-fixed @max-[24rem]:block">
            <colgroup className="@max-[24rem]:hidden">
              <col />
              <col className="w-34" />
            </colgroup>
            <TableHeader className="sr-only">
              <TableRow>
                <TableHead scope="col">Transaction</TableHead>
                <TableHead scope="col" className="text-right">
                  Amount
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="@max-[24rem]:block">
              {items.map((item, index) => {
                if (item.kind === 'group') return groupLine(item.group, index);
                if (item.kind === 'transfer') return transferLine(item, index);
                return transactionLine(item.transaction, index);
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </WidgetCard>
  );
}
