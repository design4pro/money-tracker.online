import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowRight, Pencil, Trash2 } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { AMOUNT_COLUMN, Money } from '~/components/money';
import { PageDataError } from '~/components/route-status';
import { ConfirmDialog, RowActions } from '~/components/row-actions';
import { SectionNav } from '~/components/section-nav';
import { Button } from '~/components/ui/button';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { apiSend } from '~/lib/api-client';
import { formatCount, formatDate } from '~/lib/format';
import { TRANSACTIONS_LINKS } from '~/lib/navigation';
import { filterGroups, GROUP_SORTS, groupRefusalMessage, sortGroups, type GroupSort } from '~/lib/transaction-groups';
import { cn } from '~/lib/utils';

import type { TransactionGroupDto } from '@mt/shared';

/**
 * List pattern (DESIGN.md, Tables): below a 48rem container each row is a grid. Line one: the name and the net in a
 * fixed 7.5rem column, which spans both lines. Line two: the count and the dates. The actions fold into one "…".
 */
const LIST_ROW =
  '@max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_7.5rem_auto] @max-3xl:items-center @max-3xl:gap-x-3 @max-3xl:gap-y-0.5 @max-3xl:px-3 @max-3xl:py-2.5';
const LIST_CELL = '@max-3xl:p-0';

const groupName = (group: TransactionGroupDto) => `group ${group.name}`;

/** "1 transaction", "12 transactions". */
const countText = (count: number) => `${formatCount(count)} ${count === 1 ? 'transaction' : 'transactions'}`;

/** The first and last day of the live members; one day when they are the same, nothing without a live member. */
function datesText(group: TransactionGroupDto): string {
  if (!group.dateFrom || !group.dateTo) return '–';
  const from = formatDate(group.dateFrom);
  const to = formatDate(group.dateTo);
  return from === to ? from : `${from} – ${to}`;
}

interface ViewProps {
  /** `null` when the groups could not be loaded. */
  groups: TransactionGroupDto[] | null;
  /** The currency of every net; without one the nets cannot be shown. */
  baseCurrencyCode: string | null;
  onChanged: () => void | Promise<void>;
}

/** The `/transaction-groups` page: every group with its count, dates and net, and the actions on each. */
export function TransactionGroupsView({ groups, baseCurrencyCode, onChanged }: ViewProps) {
  const searchId = useId();
  const sortId = useId();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<GroupSort>('newest');
  const [editing, setEditing] = useState<TransactionGroupDto | null>(null);
  const [deleting, setDeleting] = useState<TransactionGroupDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = useMemo(() => sortGroups(filterGroups(groups ?? [], query), sort), [groups, query, sort]);

  if (groups === null) return <PageDataError what="Transaction groups" />;

  async function run(call: () => Promise<unknown>, after: () => void) {
    setError(null);
    setPending(true);
    try {
      await call();
      after();
      await onChanged();
    } catch (e) {
      setError(groupRefusalMessage(e));
    } finally {
      setPending(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const data = new FormData(event.currentTarget);
    const note = String(data.get('note')).trim();
    void run(
      () =>
        apiSend('PATCH', `/api/transaction-groups/${editing.id}`, {
          name: String(data.get('name')).trim(),
          note: note === '' ? null : note,
        }),
      () => setEditing(null),
    );
  }

  const open = (group: TransactionGroupDto) => navigate({ to: '/transactions', search: { groupId: group.id } });

  return (
    <>
      <SectionNav label="Transactions" links={TRANSACTIONS_LINKS} />
      <h1 className="mb-4 text-2xl font-semibold">Transaction groups</h1>

      {groups.length === 0 ? (
        <div className="grid gap-2 text-muted-foreground">
          <p>No groups yet. Select transactions in the list and choose Add to group.</p>
          <div>
            <Button variant="outline" asChild>
              <Link to="/transactions">Go to transactions</Link>
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="min-w-48 flex-1 sm:max-w-sm">
              <Input
                id={searchId}
                type="search"
                aria-label="Search groups"
                placeholder="Search by name or note"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <div className="w-full sm:w-56">
              <NativeSelect
                id={sortId}
                aria-label="Sort groups"
                value={sort}
                onChange={(event) => setSort(event.target.value as GroupSort)}
              >
                {GROUP_SORTS.map(({ value, label }) => (
                  <NativeSelectOption key={value} value={value}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          </div>

          {shown.length === 0 ? (
            <p className="py-6 text-muted-foreground">No groups match this search.</p>
          ) : (
            <div className="@container">
              <Table aria-label="Transaction groups" className="table-fixed @max-3xl:block">
                <TableHeader className="@max-3xl:hidden">
                  <TableRow className="hover:bg-transparent">
                    <TableHead scope="col">Name</TableHead>
                    <TableHead scope="col" className="w-32 text-right">
                      Transactions
                    </TableHead>
                    <TableHead scope="col" className="w-48">
                      Dates
                    </TableHead>
                    <TableHead scope="col" className={cn(AMOUNT_COLUMN, 'text-right')}>
                      Net
                    </TableHead>
                    <TableHead scope="col" className="w-22">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="@max-3xl:block">
                  {shown.map((group) => (
                    <TableRow key={group.id} className={LIST_ROW}>
                      <TableCell
                        className={cn(LIST_CELL, 'min-w-0 @max-3xl:col-start-1 @max-3xl:row-start-1')}
                        title={[group.name, group.note].filter(Boolean).join(' · ')}
                      >
                        <Link
                          to="/transactions"
                          search={{ groupId: group.id }}
                          className="relative z-10 block font-medium hover:underline after:absolute after:top-1/2 after:left-1/2 after:h-6 after:w-full after:min-w-6 after:-translate-x-1/2 after:-translate-y-1/2 pointer-coarse:after:h-11 pointer-coarse:after:min-w-11"
                        >
                          <span className="block truncate">{group.name}</span>
                        </Link>
                        {group.note && (
                          <span className="block truncate text-caption text-muted-foreground">{group.note}</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums @max-3xl:hidden">
                        {countText(group.summary.count)}
                      </TableCell>
                      <TableCell
                        className="truncate text-muted-foreground tabular-nums @max-3xl:hidden"
                        title={datesText(group)}
                      >
                        {datesText(group)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          LIST_CELL,
                          'text-right [--amount-box:10rem] @max-3xl:col-start-2 @max-3xl:row-span-2 @max-3xl:row-start-1 @max-3xl:self-stretch @max-3xl:[--amount-box:7.5rem]',
                        )}
                      >
                        {baseCurrencyCode ? (
                          <Money
                            amount={group.summary.net}
                            currency={baseCurrencyCode}
                            change
                            fit="var(--amount-box)"
                            wrap
                            className="font-medium @3xl:whitespace-nowrap"
                          />
                        ) : (
                          '–'
                        )}
                      </TableCell>
                      {/* The list layout's second line: the table has these as its own columns. */}
                      <TableCell
                        className={cn(
                          LIST_CELL,
                          'hidden text-caption whitespace-normal text-muted-foreground @max-3xl:col-start-1 @max-3xl:row-start-2 @max-3xl:block',
                        )}
                      >
                        {countText(group.summary.count)} · {datesText(group)}
                      </TableCell>
                      <TableCell
                        className={cn(LIST_CELL, 'py-1 @max-3xl:col-start-3 @max-3xl:row-span-2 @max-3xl:row-start-1')}
                      >
                        <RowActions
                          name={groupName(group)}
                          primary={{ label: 'Open', icon: ArrowRight, onSelect: () => void open(group) }}
                          items={[
                            { label: 'Edit', icon: Pencil, onSelect: () => (setError(null), setEditing(group)) },
                            {
                              label: 'Delete',
                              icon: Trash2,
                              destructive: true,
                              onSelect: () => (setError(null), setDeleting(group)),
                            },
                          ]}
                          collapse
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}

      <FormDialog open={editing !== null} onClose={() => setEditing(null)} title="Edit group">
        {editing && (
          <form key={editing.id} onSubmit={save} className="grid gap-4">
            <Field>
              <FieldLabel htmlFor={`${searchId}-name`}>Name</FieldLabel>
              <Input id={`${searchId}-name`} name="name" required maxLength={100} defaultValue={editing.name} />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${searchId}-note`}>Note</FieldLabel>
              <Input id={`${searchId}-note`} name="note" maxLength={500} defaultValue={editing.note ?? ''} />
            </Field>
            <FormError message={error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                Save
              </Button>
            </div>
          </form>
        )}
      </FormDialog>
      <ConfirmDialog
        open={deleting !== null}
        title={`Delete group "${deleting?.name ?? ''}"?`}
        confirmLabel="Delete group"
        pending={pending}
        error={deleting ? error : null}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return;
          void run(
            () => apiSend('DELETE', `/api/transaction-groups/${deleting.id}`),
            () => setDeleting(null),
          );
        }}
      >
        <p>Its transactions stay.</p>
      </ConfirmDialog>
    </>
  );
}
