import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Checkbox } from '~/components/ui/checkbox';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { ApiError, apiSend } from '~/lib/api-client';
import { shiftMonth } from '~/lib/months';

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

/** A month of the budget: assign amounts to lines, see what is spent and left, add, edit and delete lines. */
export function BudgetView({ budget, categories, onChanged }: Props) {
  const id = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<BudgetLineDto | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const currency = budget.currencyCode ?? '';
  const selectable = orderTree(categories.filter((c) => c.type === 'custom')).map(({ item }) => item);

  // The form is reused for editing, so focus moves into it when a line is picked (WCAG 2.4.3).
  useEffect(() => {
    if (editing) nameField.current?.focus();
  }, [editing]);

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
        setEditing(null);
        form.reset();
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
      <Card className="mb-6">
        <CardHeader>
          <CardTitle role="heading" aria-level={2} className="text-lg">
            {editing ? `Edit line ${editing.name}` : 'Add budget line'}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form key={editing?.id ?? 'new'} onSubmit={handleLineSubmit} className="grid gap-4">
            <div className="grid max-w-sm gap-2">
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
            <div className="grid max-w-sm gap-2">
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
              <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
                <legend className="mb-1 text-sm font-medium">Categories counted in this line</legend>
                {selectable.map((category) => (
                  <label key={category.id} className="flex items-center gap-2 text-sm">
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
            <div className="flex gap-2">
              <Button type="submit" disabled={pending}>
                {editing ? 'Save line' : 'Add line'}
              </Button>
              {editing && (
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
          <FormError message={error} />
        </CardContent>
      </Card>

      <div className="mb-4 flex flex-wrap items-center gap-4">
        <Button type="button" variant="outline" disabled={pending} onClick={() => void copyFromPreviousMonth()}>
          Copy assignments from previous month
        </Button>
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}
      </div>
      {budget.lines.length === 0 ? (
        <p className="text-muted-foreground">No budget lines yet.</p>
      ) : (
        <Table aria-label={`Budget for ${budget.month}`}>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Line</TableHead>
              <TableHead scope="col">Assigned</TableHead>
              <TableHead scope="col" className="text-right">
                Carried in
              </TableHead>
              <TableHead scope="col" className="text-right">
                Spent
              </TableHead>
              <TableHead scope="col" className="text-right">
                Remaining
              </TableHead>
              <TableHead scope="col">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {budget.lines.map((line) => (
              <TableRow key={line.id}>
                <TableCell>
                  {line.name}
                  {line.categoryIds.length > 0 && (
                    <span className="block text-sm text-muted-foreground">{names(line)}</span>
                  )}
                </TableCell>
                <TableCell>
                  {/* Keyed by the stored amount so the field shows the saved value after a reload. */}
                  <form key={line.assigned} onSubmit={(event) => handleAssign(event, line)} className="flex gap-2">
                    <Input
                      name="amount"
                      inputMode="decimal"
                      aria-label={`Assigned for ${line.name}`}
                      className="w-28"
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
                <TableCell className="text-right">
                  <Money amount={line.carriedIn} currency={currency} />
                </TableCell>
                <TableCell className="text-right">
                  <Money amount={line.spent} currency={currency} />
                </TableCell>
                <TableCell className="text-right">
                  <Money amount={line.remaining} currency={currency} />
                  {line.remaining.startsWith('-') && <span className="ml-1 text-sm">over</span>}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Edit line ${line.name}`}
                    onClick={() => setEditing(line)}
                  >
                    Edit
                  </Button>
                  {confirming === line.id ? (
                    <>
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={pending}
                        aria-label={`Confirm delete line ${line.name}`}
                        onClick={() =>
                          run(
                            () => apiSend('DELETE', `/api/budget/lines/${line.id}`),
                            () => setConfirming(null),
                          )
                        }
                      >
                        Confirm delete
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete line ${line.name}`}
                      onClick={() => setConfirming(line.id)}
                    >
                      Delete
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableHead scope="row">Total</TableHead>
              <TableCell>
                <Money amount={budget.totals.assigned} currency={currency} />
              </TableCell>
              <TableCell className="text-right">
                <Money amount={budget.totals.carriedIn} currency={currency} />
              </TableCell>
              <TableCell className="text-right">
                <Money amount={budget.totals.spent} currency={currency} />
              </TableCell>
              <TableCell className="text-right">
                <Money amount={budget.totals.remaining} currency={currency} />
              </TableCell>
              <TableCell />
            </TableRow>
          </TableFooter>
        </Table>
      )}
      <p className="mt-4 text-sm text-muted-foreground">
        Not in any line: <Money amount={budget.unbudgeted} currency={currency} />
      </p>
    </>
  );
}
