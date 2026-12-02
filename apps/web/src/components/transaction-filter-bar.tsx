import { useId, type FormEvent } from 'react';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Select } from '~/components/ui/select';

import { categoryPath, orderTree } from '@mt/shared';
import type { AccountDto, CategoryDto, PayeeDto, TagDto, TransactionFilters } from '@mt/shared';

interface Props {
  accounts: AccountDto[];
  categories: CategoryDto[];
  tags?: TagDto[];
  payees?: PayeeDto[];
  filters: TransactionFilters;
  onApply: (filters: TransactionFilters) => void;
}

/** Empty form values are dropped, so an untouched field never becomes a filter. */
function readFilters(data: FormData, trashed: boolean | undefined): TransactionFilters {
  const text = (name: string) => String(data.get(name) ?? '').trim() || undefined;
  const planned = text('isPlanned');
  return {
    accountId: text('accountId'),
    from: text('from'),
    to: text('to'),
    type: text('type') as TransactionFilters['type'],
    categoryId: text('categoryId'),
    minAmount: text('minAmount'),
    maxAmount: text('maxAmount'),
    q: text('q'),
    tagId: text('tagId'),
    payeeId: text('payeeId'),
    isPlanned: planned === undefined ? undefined : planned === 'true',
    trashed,
  };
}

export function TransactionFilterBar({ accounts, categories, tags = [], payees = [], filters, onApply }: Props) {
  const id = useId();
  const field = (name: string) => `${id}-${name}`;
  const categoryOptions = orderTree(categories.filter((c) => c.type === 'custom'));

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onApply(readFilters(new FormData(event.currentTarget), filters.trashed));
  }

  return (
    <form
      role="search"
      aria-label="Filter transactions"
      onSubmit={handleSubmit}
      className="mb-4 grid gap-3 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-4"
    >
      <div className="grid gap-1">
        <Label htmlFor={field('accountId')}>Filter by account</Label>
        <Select id={field('accountId')} name="accountId" defaultValue={filters.accountId ?? ''}>
          <option value="">All accounts</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="grid gap-1">
        <Label htmlFor={field('q')}>Search notes</Label>
        <Input id={field('q')} name="q" type="search" defaultValue={filters.q ?? ''} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={field('type')}>Type</Label>
        <Select id={field('type')} name="type" defaultValue={filters.type ?? ''}>
          <option value="">Any type</option>
          <option value="expense">Expense</option>
          <option value="income">Income</option>
        </Select>
      </div>
      <div className="grid gap-1">
        <Label htmlFor={field('categoryId')}>Filter by category</Label>
        <Select id={field('categoryId')} name="categoryId" defaultValue={filters.categoryId ?? ''}>
          <option value="">All categories</option>
          {categoryOptions.map(({ item }) => (
            <option key={item.id} value={item.id}>
              {categoryPath(item.id, categories)}
            </option>
          ))}
        </Select>
      </div>
      {tags.length > 0 && (
        <div className="grid gap-1">
          <Label htmlFor={field('tagId')}>Filter by tag</Label>
          <Select id={field('tagId')} name="tagId" defaultValue={filters.tagId ?? ''}>
            <option value="">All tags</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      {payees.length > 0 && (
        <div className="grid gap-1">
          <Label htmlFor={field('payeeId')}>Filter by payee</Label>
          <Select id={field('payeeId')} name="payeeId" defaultValue={filters.payeeId ?? ''}>
            <option value="">All payees</option>
            {payees.map((payee) => (
              <option key={payee.id} value={payee.id}>
                {payee.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      <div className="grid gap-1">
        <Label htmlFor={field('from')}>From date</Label>
        <Input id={field('from')} name="from" type="date" defaultValue={filters.from?.slice(0, 10) ?? ''} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={field('to')}>To date</Label>
        <Input id={field('to')} name="to" type="date" defaultValue={filters.to?.slice(0, 10) ?? ''} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={field('minAmount')}>Minimum value</Label>
        <Input id={field('minAmount')} name="minAmount" inputMode="decimal" defaultValue={filters.minAmount ?? ''} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={field('maxAmount')}>Maximum value</Label>
        <Input id={field('maxAmount')} name="maxAmount" inputMode="decimal" defaultValue={filters.maxAmount ?? ''} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={field('isPlanned')}>Planned</Label>
        <Select
          id={field('isPlanned')}
          name="isPlanned"
          defaultValue={filters.isPlanned === undefined ? '' : String(filters.isPlanned)}
        >
          <option value="">Planned and real</option>
          <option value="true">Only planned</option>
          <option value="false">Only real</option>
        </Select>
      </div>
      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-3">
        <Button type="submit">Apply filters</Button>
        <Button type="button" variant="outline" onClick={() => onApply({ trashed: filters.trashed })}>
          Reset filters
        </Button>
      </div>
    </form>
  );
}
