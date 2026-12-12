import { useId, type FormEvent } from 'react';
import { Button } from '~/components/ui/button';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';

import { categoryPath, NO_ID, orderTree } from '@mt/shared';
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
    // "Without subcategories" says nothing without a category to take alone.
    categoryOnly: (text('categoryOnly') === 'true' && ![undefined, NO_ID].includes(text('categoryId'))) || undefined,
    counted: text('counted') === 'true' || undefined,
    measure: text('measure') as TransactionFilters['measure'],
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
    // The group and the tracker are not fields of this form; applying other filters keeps the list scoped to them.
    // Nor is the netting period, which stays with the report figure.
    const next = readFilters(new FormData(event.currentTarget), filters.trashed);
    onApply({
      ...next,
      netPeriod: next.measure && filters.netPeriod,
      groupId: filters.groupId,
      trackerId: filters.trackerId,
    });
  }

  return (
    <form
      role="search"
      aria-label="Filter transactions"
      onSubmit={handleSubmit}
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      <Field>
        <FieldLabel htmlFor={field('accountId')}>Filter by account</FieldLabel>
        <NativeSelect id={field('accountId')} name="accountId" defaultValue={filters.accountId ?? ''}>
          <NativeSelectOption value="">All accounts</NativeSelectOption>
          {accounts.map((account) => (
            <NativeSelectOption key={account.id} value={account.id}>
              {account.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor={field('q')}>Search notes</FieldLabel>
        <Input id={field('q')} name="q" type="search" defaultValue={filters.q ?? ''} />
      </Field>
      <Field>
        <FieldLabel htmlFor={field('type')}>Type</FieldLabel>
        <NativeSelect id={field('type')} name="type" defaultValue={filters.type ?? ''}>
          <NativeSelectOption value="">Any type</NativeSelectOption>
          <NativeSelectOption value="expense">Expense</NativeSelectOption>
          <NativeSelectOption value="income">Income</NativeSelectOption>
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor={field('categoryId')}>Filter by category</FieldLabel>
        <NativeSelect id={field('categoryId')} name="categoryId" defaultValue={filters.categoryId ?? ''}>
          <NativeSelectOption value="">All categories</NativeSelectOption>
          <NativeSelectOption value={NO_ID}>No category</NativeSelectOption>
          {categoryOptions.map(({ item }) => (
            <NativeSelectOption key={item.id} value={item.id}>
              {categoryPath(item.id, categories)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor={field('categoryOnly')}>Subcategories</FieldLabel>
        <NativeSelect id={field('categoryOnly')} name="categoryOnly" defaultValue={filters.categoryOnly ? 'true' : ''}>
          <NativeSelectOption value="">Include subcategories</NativeSelectOption>
          <NativeSelectOption value="true">Without subcategories</NativeSelectOption>
        </NativeSelect>
      </Field>
      {(tags.length > 0 || filters.tagId) && (
        <Field>
          <FieldLabel htmlFor={field('tagId')}>Filter by tag</FieldLabel>
          <NativeSelect id={field('tagId')} name="tagId" defaultValue={filters.tagId ?? ''}>
            <NativeSelectOption value="">All tags</NativeSelectOption>
            <NativeSelectOption value={NO_ID}>No tag</NativeSelectOption>
            {tags.map((tag) => (
              <NativeSelectOption key={tag.id} value={tag.id}>
                {tag.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      )}
      {(payees.length > 0 || filters.payeeId) && (
        <Field>
          <FieldLabel htmlFor={field('payeeId')}>Filter by payee</FieldLabel>
          <NativeSelect id={field('payeeId')} name="payeeId" defaultValue={filters.payeeId ?? ''}>
            <NativeSelectOption value="">All payees</NativeSelectOption>
            <NativeSelectOption value={NO_ID}>No payee</NativeSelectOption>
            {payees.map((payee) => (
              <NativeSelectOption key={payee.id} value={payee.id}>
                {payee.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor={field('from')}>From date</FieldLabel>
        <Input id={field('from')} name="from" type="date" defaultValue={filters.from?.slice(0, 10) ?? ''} />
      </Field>
      <Field>
        <FieldLabel htmlFor={field('to')}>To date</FieldLabel>
        <Input id={field('to')} name="to" type="date" defaultValue={filters.to?.slice(0, 10) ?? ''} />
      </Field>
      <Field>
        <FieldLabel htmlFor={field('minAmount')}>Minimum value</FieldLabel>
        <Input id={field('minAmount')} name="minAmount" inputMode="decimal" defaultValue={filters.minAmount ?? ''} />
      </Field>
      <Field>
        <FieldLabel htmlFor={field('maxAmount')}>Maximum value</FieldLabel>
        <Input id={field('maxAmount')} name="maxAmount" inputMode="decimal" defaultValue={filters.maxAmount ?? ''} />
      </Field>
      <Field>
        <FieldLabel htmlFor={field('isPlanned')}>Planned</FieldLabel>
        <NativeSelect
          id={field('isPlanned')}
          name="isPlanned"
          defaultValue={filters.isPlanned === undefined ? '' : String(filters.isPlanned)}
        >
          <NativeSelectOption value="">Planned and real</NativeSelectOption>
          <NativeSelectOption value="true">Only planned</NativeSelectOption>
          <NativeSelectOption value="false">Only real</NativeSelectOption>
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor={field('counted')}>Statistics</FieldLabel>
        <NativeSelect id={field('counted')} name="counted" defaultValue={filters.counted ? 'true' : ''}>
          <NativeSelectOption value="">All transactions</NativeSelectOption>
          <NativeSelectOption value="true">Only counted in statistics</NativeSelectOption>
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor={field('measure')}>Report figure</FieldLabel>
        <NativeSelect id={field('measure')} name="measure" defaultValue={filters.measure ?? ''}>
          <NativeSelectOption value="">None</NativeSelectOption>
          <NativeSelectOption value="expense">Expenses, less refunds</NativeSelectOption>
          <NativeSelectOption value="income">Income</NativeSelectOption>
        </NativeSelect>
      </Field>
      <div className="flex flex-wrap justify-end gap-2 pt-2 sm:col-span-full">
        <Button type="button" variant="outline" onClick={() => onApply({ trashed: filters.trashed })}>
          Reset filters
        </Button>
        <Button type="submit">Apply filters</Button>
      </div>
    </form>
  );
}
