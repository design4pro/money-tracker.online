import { X } from 'lucide-react';
import { Button } from '~/components/ui/button';
import { formatDate } from '~/lib/format';

import { categoryPath, NO_ID } from '@mt/shared';
import type {
  AccountDto,
  CategoryDto,
  PayeeDto,
  TagDto,
  TrackerDto,
  TransactionFilters,
  TransactionGroupDto,
} from '@mt/shared';

type FilterKey = Exclude<keyof TransactionFilters, 'trashed' | 'cursor'>;

/** The filters without `key` and without what only narrows it. */
export function withoutFilter(filters: TransactionFilters, key: FilterKey): TransactionFilters {
  return {
    ...filters,
    [key]: undefined,
    ...(key === 'categoryId' && { categoryOnly: undefined }),
    ...(key === 'measure' && { netPeriod: undefined }),
  };
}

/** A readable name for each active filter, in the order the filter form lists them. */
export function describeFilters(
  filters: TransactionFilters,
  names: {
    accounts: AccountDto[];
    categories: CategoryDto[];
    tags: TagDto[];
    payees: PayeeDto[];
    groups?: TransactionGroupDto[];
    trackers?: TrackerDto[];
  },
): { key: FilterKey; text: string }[] {
  const find = <T extends { id: string; name: string }>(list: T[], id: string) =>
    list.find((item) => item.id === id)?.name ?? 'Unknown';
  const chips: { key: FilterKey; text: string }[] = [];
  if (filters.accountId) chips.push({ key: 'accountId', text: `Account: ${find(names.accounts, filters.accountId)}` });
  if (filters.q) chips.push({ key: 'q', text: `Note contains “${filters.q}”` });
  if (filters.type) chips.push({ key: 'type', text: filters.type === 'income' ? 'Income only' : 'Expenses only' });
  if (filters.categoryId) {
    const text =
      filters.categoryId === NO_ID ? 'No category' : `Category: ${categoryPath(filters.categoryId, names.categories)}`;
    chips.push({ key: 'categoryId', text });
  }
  if (filters.categoryOnly) chips.push({ key: 'categoryOnly', text: 'Without subcategories' });
  if (filters.tagId) {
    const text = filters.tagId === NO_ID ? 'No tag' : `Tag: ${find(names.tags, filters.tagId)}`;
    chips.push({ key: 'tagId', text });
  }
  if (filters.payeeId) {
    const text = filters.payeeId === NO_ID ? 'No payee' : `Payee: ${find(names.payees, filters.payeeId)}`;
    chips.push({ key: 'payeeId', text });
  }
  if (filters.groupId) chips.push({ key: 'groupId', text: `Group: ${find(names.groups ?? [], filters.groupId)}` });
  if (filters.trackerId) {
    chips.push({ key: 'trackerId', text: `Tracker: ${find(names.trackers ?? [], filters.trackerId)}` });
  }
  if (filters.from) chips.push({ key: 'from', text: `From ${formatDate(filters.from)}` });
  if (filters.to) chips.push({ key: 'to', text: `To ${formatDate(filters.to)}` });
  if (filters.minAmount) chips.push({ key: 'minAmount', text: `At least ${filters.minAmount}` });
  if (filters.maxAmount) chips.push({ key: 'maxAmount', text: `At most ${filters.maxAmount}` });
  if (filters.counted) chips.push({ key: 'counted', text: 'Counted in statistics' });
  if (filters.measure) {
    const text = filters.measure === 'income' ? 'Report income' : 'Report expenses, less refunds';
    chips.push({ key: 'measure', text });
  }
  if (filters.netPeriod) chips.push({ key: 'netPeriod', text: `Refunds netted by ${filters.netPeriod}` });
  if (filters.isPlanned !== undefined) {
    chips.push({ key: 'isPlanned', text: filters.isPlanned ? 'Planned only' : 'Real only' });
  }
  return chips;
}

/** The active filters as removable chips, so the list's scope is visible without opening the filter form. */
export function ActiveFilters({
  chips,
  onRemove,
  onClear,
}: {
  chips: { key: FilterKey; text: string }[];
  onRemove: (key: FilterKey) => void;
  onClear: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    // `contents` lets the chips wrap with the toolbar buttons; `role` keeps the list semantics Safari drops.
    <ul role="list" aria-label="Active filters" className="contents">
      {chips.map((chip) => (
        <li key={chip.key}>
          <Button
            variant="secondary"
            size="sm"
            className="h-8 rounded-full pr-2 pl-3 font-normal pointer-coarse:h-11"
            aria-label={`Remove filter: ${chip.text}`}
            onClick={() => onRemove(chip.key)}
          >
            <span className="max-w-56 truncate">{chip.text}</span>
            <X aria-hidden="true" className="text-muted-foreground" />
          </Button>
        </li>
      ))}
      {chips.length > 1 && (
        <li>
          <Button variant="link" size="sm" className="h-8 px-1 pointer-coarse:h-11" onClick={onClear}>
            Clear all
          </Button>
        </li>
      )}
    </ul>
  );
}
