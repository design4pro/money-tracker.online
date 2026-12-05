import { useId, useRef, useState } from 'react';
import { FormError } from '~/components/form-error';
import { AmountsShown } from '~/components/hide-amounts';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { ApiError, apiSend } from '~/lib/api-client';
import { splitRemainder } from '~/lib/splits';

import { categoryPath, type CategoryDto, type TransactionDto } from '@mt/shared';

interface Row {
  key: number;
  categoryId: string;
  amount: string;
  note: string;
}

interface Props {
  transaction: TransactionDto;
  categories: CategoryDto[];
  onDone: () => void | Promise<void>;
}

const MAX_SPLITS = 20;

/** Divides a transaction between categories; the parts must add up to its amount. */
export function SplitsEditor({ transaction, categories, onDone }: Props) {
  const id = useId();
  const nextKey = useRef(0);
  const newRow = (partial: Partial<Row> = {}): Row => ({
    key: nextKey.current++,
    categoryId: '',
    amount: '',
    note: '',
    ...partial,
  });
  const [rows, setRows] = useState<Row[]>(() =>
    transaction.splits.length > 0
      ? transaction.splits.map((s) => newRow({ categoryId: s.categoryId ?? '', amount: s.amount, note: s.note ?? '' }))
      : [newRow({ amount: transaction.amount }), newRow()],
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const remaining = splitRemainder(
    transaction.amount,
    rows.map((row) => row.amount),
  );
  const balanced = remaining === '0';
  const selectable = categories.filter((c) => c.type === 'custom' && !c.archived);
  const update = (key: number, change: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));

  async function save(splits: { categoryId: string | null; amount: string; note: string | null }[]) {
    setError(null);
    setPending(true);
    try {
      await apiSend('PUT', `/api/transactions/${transaction.id}/splits`, { splits });
      await onDone();
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === 'splits_total_mismatch'
          ? 'The parts must add up to the amount of the transaction.'
          : e instanceof Error
            ? e.message
            : 'Something went wrong. Try again.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          Split transaction
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save(
              rows.map((row) => ({
                categoryId: row.categoryId || null,
                amount: row.amount.trim(),
                note: row.note.trim() || null,
              })),
            );
          }}
          className="grid gap-4"
        >
          {rows.map((row, index) => (
            <fieldset key={row.key} className="grid gap-4 sm:grid-cols-4">
              <legend className="mb-1 text-sm font-medium">Part {index + 1}</legend>
              <Field>
                <FieldLabel htmlFor={`${id}-category-${row.key}`}>{`Category of part ${index + 1}`}</FieldLabel>
                <NativeSelect
                  id={`${id}-category-${row.key}`}
                  value={row.categoryId}
                  onChange={(event) => update(row.key, { categoryId: event.target.value })}
                >
                  <NativeSelectOption value="">No category</NativeSelectOption>
                  {selectable.map((category) => (
                    <NativeSelectOption key={category.id} value={category.id}>
                      {categoryPath(category.id, categories)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-amount-${row.key}`}>{`Amount of part ${index + 1}`}</FieldLabel>
                <Input
                  id={`${id}-amount-${row.key}`}
                  inputMode="decimal"
                  required
                  value={row.amount}
                  onChange={(event) => update(row.key, { amount: event.target.value })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-note-${row.key}`}>{`Note of part ${index + 1}`}</FieldLabel>
                <Input
                  id={`${id}-note-${row.key}`}
                  maxLength={2048}
                  value={row.note}
                  onChange={(event) => update(row.key, { note: event.target.value })}
                />
              </Field>
              {rows.length > 2 && (
                <div className="flex items-end">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}
                    aria-label={`Remove part ${index + 1}`}
                  >
                    Remove
                  </Button>
                </div>
              )}
            </fieldset>
          ))}
          <p role="status" className="text-sm">
            {balanced ? (
              'The parts add up to the amount.'
            ) : (
              <>
                {/* The user is splitting the amount right now, so this figure shows even while amounts are hidden. */}
                Left to assign:{' '}
                <AmountsShown>
                  <Money amount={remaining} currency={transaction.currencyCode} />
                </AmountsShown>
              </>
            )}
          </p>
          <FormError message={error} />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={rows.length >= MAX_SPLITS}
              onClick={() => setRows((current) => [...current, newRow({ amount: balanced ? '' : remaining })])}
            >
              Add part
            </Button>
            <Button type="submit" variant="outline" disabled={pending || !balanced}>
              Save split
            </Button>
            {transaction.splits.length > 0 && (
              <Button type="button" variant="outline" disabled={pending} onClick={() => void save([])}>
                Remove split
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
