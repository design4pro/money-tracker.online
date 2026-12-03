import { Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { FormError } from '~/components/form-error';
import { useAmountsHidden } from '~/components/hide-amounts';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { ConfirmDialog, RowActions } from '~/components/row-actions';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { ApiError, apiSend } from '~/lib/api-client';
import { shiftMonth } from '~/lib/months';
import { cn } from '~/lib/utils';

import { categoryPath, orderTree } from '@mt/shared';
import type { BudgetDto, BudgetLineDto, CategoryDto } from '@mt/shared';

interface Props {
  budget: BudgetDto;
  /** Needed to name the categories of a line. */
  categories: CategoryDto[];
  onChanged: () => void | Promise<void>;
}

const CARRY_LABELS = {
  none: 'Nothing',
  floor: 'Unspent amount only',
  signed: 'Unspent and overspent amount',
} as const;

/**
 * List pattern (DESIGN.md, Tables): below a 55rem container, where the table's five fixed columns leave the line's
 * name too little room, each budget line becomes a statement. The name (and its categories) and the "…" menu come
 * first, then one figure per line in the table's order: Assigned, Carried in, Spent and Left. Each figure has its
 * label on the left and its amount on the right, so an amount always has the row's width less its label, and no two
 * amounts share a line. The rows are as tall whether amounts show or are hidden.
 */
const LIST = {
  row: '@max-[55rem]:grid @max-[55rem]:grid-cols-[minmax(0,1fr)_auto] @max-[55rem]:items-center @max-[55rem]:gap-x-3 @max-[55rem]:gap-y-1 @max-[55rem]:px-3 @max-[55rem]:py-3',
  name: '@max-[55rem]:col-start-1 @max-[55rem]:row-start-1 @max-[55rem]:p-0',
  actions: '@max-[55rem]:col-start-2 @max-[55rem]:row-start-1 @max-[55rem]:p-0',
  assigned: '@max-[55rem]:col-span-2 @max-[55rem]:row-start-2 @max-[55rem]:p-0',
  carried:
    '@max-[55rem]:row-start-3 @max-[55rem]:col-span-2 @max-[55rem]:flex @max-[55rem]:justify-between @max-[55rem]:gap-3 @max-[55rem]:p-0 @max-[55rem]:text-caption @max-[55rem]:text-muted-foreground',
  spent:
    '@max-[55rem]:row-start-4 @max-[55rem]:col-span-2 @max-[55rem]:flex @max-[55rem]:justify-between @max-[55rem]:gap-3 @max-[55rem]:p-0 @max-[55rem]:text-caption @max-[55rem]:text-muted-foreground',
  remaining:
    '@max-[55rem]:row-start-5 @max-[55rem]:col-span-2 @max-[55rem]:flex @max-[55rem]:justify-between @max-[55rem]:gap-3 @max-[55rem]:p-0',
};

/**
 * A column's name, written next to the figure only in the list layout, where the header row is hidden. It stays
 * quiet (regular weight, muted) in every row, the total included, so only the figures carry weight.
 */
function ListLabel({ children }: { children: string }) {
  return (
    <>
      <span className="hidden font-normal whitespace-nowrap text-muted-foreground @max-[55rem]:inline">
        {children}
      </span>{' '}
    </>
  );
}

/**
 * In the table, a figure of the Assigned column that is not a field (the header, the total, a masked amount) ends
 * where the figures in the fields end: it takes the field's width and padding, and an unseen copy of the "Set" button
 * keeps the button's place. A wider figure overflows to the left. In the list layout the label sits on the left and
 * the figure on the right, as on the other lines.
 */
function AssignedFigure({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center justify-between gap-3 @min-[55rem]:justify-start @min-[55rem]:gap-2">
      <span className="contents @min-[55rem]:flex @min-[55rem]:w-24 @min-[55rem]:justify-end @min-[55rem]:border @min-[55rem]:border-transparent @min-[55rem]:px-3">
        {children}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        tabIndex={-1}
        aria-hidden="true"
        className="invisible hidden @min-[55rem]:inline-flex"
      >
        Set
      </Button>
    </span>
  );
}

/** A month of the budget: assign amounts to lines, see what is spent and left, add, edit and delete lines. */
export function BudgetView({ budget, categories, onChanged }: Props) {
  // While amounts are hidden, "Assigned" shows the masked amount instead of its field; showing amounts brings it back.
  const amountsHidden = useAmountsHidden();
  const id = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<BudgetLineDto | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState<BudgetLineDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const currency = budget.currencyCode ?? '';
  const selectable = orderTree(categories.filter((c) => c.type === 'custom')).map(({ item }) => item);
  const formOpen = adding || editing !== null;

  function closeForm() {
    setAdding(false);
    setEditing(null);
    setError(null);
  }

  // The dialog opens with focus in the line's name (WCAG 2.4.3).
  useEffect(() => {
    if (formOpen) nameField.current?.focus();
  }, [formOpen]);

  async function run(call: () => Promise<unknown>, after?: () => void) {
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      await call();
      after?.();
      await onChanged();
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? 'A category can belong to one line only. Remove it from the other line first.'
          : e instanceof Error
            ? e.message
            : 'Something went wrong. Try again.',
      );
    } finally {
      setPending(false);
    }
  }

  function handleLineSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = {
      name: String(data.get('name')).trim(),
      categoryIds: data.getAll('categoryId').map(String),
      carry: String(data.get('carry')),
    };
    void run(
      () =>
        editing
          ? apiSend('PATCH', `/api/budget/lines/${editing.id}`, body)
          : apiSend('POST', '/api/budget/lines', body),
      () => {
        form.reset();
        closeForm();
      },
    );
  }

  function handleAssign(event: FormEvent<HTMLFormElement>, line: BudgetLineDto) {
    event.preventDefault();
    const amount = String(new FormData(event.currentTarget).get('amount')).trim() || '0';
    void run(() => apiSend('PUT', `/api/budget/lines/${line.id}/assignments/${budget.month}`, { amount }));
  }

  async function copyFromPreviousMonth() {
    await run(async () => {
      const { copied } = await apiSend<{ copied: number }>('POST', '/api/budget/copy', {
        from: shiftMonth(budget.month, -1),
        to: budget.month,
      });
      setNotice(copied === 0 ? 'Nothing to copy.' : `Copied ${copied} ${copied === 1 ? 'assignment' : 'assignments'}.`);
    });
  }

  const names = (line: BudgetLineDto) =>
    line.categoryIds.map((categoryId) => categoryPath(categoryId, categories)).join(', ');

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" />
          Add line
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => void copyFromPreviousMonth()}>
          <Copy aria-hidden="true" />
          Copy previous month
        </Button>
        {notice && (
          <p role="status" className="text-sm text-muted-foreground">
            {notice}
          </p>
        )}
      </div>
      {/* Errors of the line form and of a delete show inside their dialogs; the rest show here. */}
      {!formOpen && !confirming && <FormError message={error} />}

      <FormDialog open={formOpen} onClose={closeForm} title={editing ? `Edit line ${editing.name}` : 'Add budget line'}>
        <form key={editing?.id ?? 'new'} onSubmit={handleLineSubmit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor={`${id}-name`}>Line name</Label>
            <Input
              id={`${id}-name`}
              name="name"
              ref={nameField}
              required
              maxLength={200}
              defaultValue={editing?.name ?? ''}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-carry`}>Carry over to the next month</Label>
            <NativeSelect id={`${id}-carry`} name="carry" defaultValue={editing?.carry ?? 'none'}>
              {Object.entries(CARRY_LABELS).map(([value, label]) => (
                <NativeSelectOption key={value} value={value}>
                  {label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          {selectable.length > 0 && (
            <fieldset className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-medium">Categories counted in this line</legend>
              {selectable.map((category) => (
                <label key={category.id} className="flex min-h-9 items-center gap-2 text-sm">
                  <Checkbox
                    name="categoryId"
                    value={category.id}
                    defaultChecked={editing?.categoryIds.includes(category.id) ?? false}
                  />
                  {categoryPath(category.id, categories)}
                </label>
              ))}
            </fieldset>
          )}
          <FormError message={error} />
          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="submit" disabled={pending}>
              {editing ? 'Save line' : 'Add line'}
            </Button>
            <Button type="button" variant="outline" onClick={closeForm}>
              Cancel
            </Button>
          </div>
        </form>
      </FormDialog>

      <ConfirmDialog
        open={confirming !== null}
        title={`Delete line ${confirming?.name ?? ''}?`}
        confirmLabel="Delete line"
        pending={pending}
        error={confirming ? error : null}
        onCancel={() => {
          setConfirming(null);
          setError(null);
        }}
        onConfirm={() => {
          if (!confirming) return;
          void run(
            () => apiSend('DELETE', `/api/budget/lines/${confirming.id}`),
            () => setConfirming(null),
          );
        }}
      />

      {budget.lines.length === 0 ? (
        <p className="py-6 text-muted-foreground">No budget lines yet.</p>
      ) : (
        <div className="@container">
          <Table aria-label={`Budget for ${budget.month}`} className="table-fixed @max-[55rem]:block">
            <TableHeader className="@max-[55rem]:hidden">
              <TableRow className="hover:bg-transparent">
                <TableHead scope="col">Line</TableHead>
                <TableHead scope="col" className="w-44">
                  <AssignedFigure>Assigned</AssignedFigure>
                </TableHead>
                <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                  Carried in
                </TableHead>
                <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                  Spent
                </TableHead>
                <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                  Remaining
                </TableHead>
                <TableHead scope="col" className="w-22">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="@max-[55rem]:block">
              {budget.lines.map((line) => (
                <TableRow key={line.id} className={LIST.row}>
                  <TableCell className={LIST.name}>
                    <span className="block truncate font-medium" title={line.name}>
                      {line.name}
                    </span>
                    {line.categoryIds.length > 0 && (
                      <span className="block truncate text-caption text-muted-foreground" title={names(line)}>
                        {names(line)}
                      </span>
                    )}
                  </TableCell>
                  {amountsHidden ? (
                    // The dots end where the field's figure ends, like the header and the total. In the list the line
                    // is as tall as the field (36px), so the rows below it stay where they were.
                    <TableCell className={cn(LIST.assigned, '@max-[55rem]:leading-9')}>
                      <AssignedFigure>
                        <ListLabel>Assigned</ListLabel>
                        <Money amount={line.assigned} currency={currency} fit={AMOUNT_BOX} />
                      </AssignedFigure>
                    </TableCell>
                  ) : (
                    <TableCell className={LIST.assigned}>
                      {/* Keyed by the stored amount so the field shows the saved value after a reload. */}
                      <form
                        key={line.assigned}
                        onSubmit={(event) => handleAssign(event, line)}
                        className="flex items-center gap-2"
                      >
                        <span
                          aria-hidden="true"
                          className="mr-auto hidden text-sm text-muted-foreground @max-[55rem]:inline"
                        >
                          Assigned
                        </span>
                        <Input
                          name="amount"
                          inputMode="decimal"
                          aria-label={`Assigned for ${line.name}`}
                          className="w-24 text-right tabular-nums"
                          defaultValue={line.assigned}
                        />
                        <Button
                          type="submit"
                          variant="outline"
                          size="sm"
                          disabled={pending}
                          aria-label={`Set ${line.name}`}
                        >
                          Set
                        </Button>
                      </form>
                    </TableCell>
                  )}
                  <TableCell className={cn('text-right', LIST.carried)}>
                    <ListLabel>Carried in</ListLabel>
                    <Money amount={line.carriedIn} currency={currency} fit={AMOUNT_BOX} />
                  </TableCell>
                  <TableCell className={cn('text-right', LIST.spent)}>
                    <ListLabel>Spent</ListLabel>
                    <Money amount={line.spent} currency={currency} fit={AMOUNT_BOX} />
                  </TableCell>
                  <TableCell className={cn('text-right font-medium', LIST.remaining)}>
                    <ListLabel>Left</ListLabel>
                    <span>
                      <Money amount={line.remaining} currency={currency} fit={AMOUNT_BOX} />
                      {/*
                        In the table the minus and the danger colour say it; the list spells it out. While amounts are
                        hidden the word goes too, so an overspent line looks like any other.
                      */}
                      {!amountsHidden && line.remaining.startsWith('-') && (
                        <span className="ml-1 hidden text-sm text-destructive @max-[55rem]:inline">over</span>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className={cn('py-1', LIST.actions)}>
                    <RowActions
                      name={`line ${line.name}`}
                      primary={{ label: 'Edit', icon: Pencil, onSelect: () => setEditing(line) }}
                      items={[
                        {
                          label: 'Delete',
                          icon: Trash2,
                          destructive: true,
                          onSelect: () => {
                            setError(null);
                            setConfirming(line);
                          },
                        },
                      ]}
                      collapse
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter className="@max-[55rem]:block">
              <TableRow className={LIST.row}>
                <TableHead scope="row" className={cn('h-auto', LIST.name)}>
                  Total
                </TableHead>
                <TableCell className={LIST.assigned}>
                  <AssignedFigure>
                    <ListLabel>Assigned</ListLabel>
                    <Money amount={budget.totals.assigned} currency={currency} fit={AMOUNT_BOX} />
                  </AssignedFigure>
                </TableCell>
                <TableCell className={cn('text-right', LIST.carried)}>
                  <ListLabel>Carried in</ListLabel>
                  <Money amount={budget.totals.carriedIn} currency={currency} fit={AMOUNT_BOX} />
                </TableCell>
                <TableCell className={cn('text-right', LIST.spent)}>
                  <ListLabel>Spent</ListLabel>
                  <Money amount={budget.totals.spent} currency={currency} fit={AMOUNT_BOX} />
                </TableCell>
                <TableCell className={cn('text-right', LIST.remaining)}>
                  <ListLabel>Left</ListLabel>
                  <Money amount={budget.totals.remaining} currency={currency} fit={AMOUNT_BOX} />
                </TableCell>
                {/* In the list layout this keeps the "…" button's height, so the total's first line is as tall as a row's. */}
                <TableCell className={LIST.actions} aria-hidden="true">
                  <span className="hidden size-9 pointer-coarse:size-11 @max-[55rem]:block" />
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
      <p className="mt-4 text-sm text-muted-foreground">
        Not in any line: <Money amount={budget.unbudgeted} currency={currency} />
      </p>
    </>
  );
}
