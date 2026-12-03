import { useId, useState } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { apiSend } from '~/lib/api-client';

import { categoryPath, orderTree } from '@mt/shared';
import type { CategoryDto } from '@mt/shared';

interface BulkResult {
  processed: number;
  skipped: string[];
}

interface Props {
  ids: string[];
  /** The trash offers Restore and Delete permanently; the list offers Trash and Set category. */
  trashed?: boolean;
  categories: CategoryDto[];
  onDone: () => void | Promise<void>;
}

/** Actions for the rows ticked in the table. Permanent deletion needs a second, explicit confirmation. */
export function BulkActions({ ids, trashed, categories, onDone }: Props) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [categoryId, setCategoryId] = useState('');

  async function run(path: string, body: Record<string, unknown>) {
    setError(null);
    setMessage(null);
    setPending(true);
    try {
      const result = await apiSend<BulkResult>('POST', `/api/transactions/${path}`, { ids, ...body });
      setConfirmingDelete(false);
      await onDone();
      const skipped = result.skipped.length;
      setMessage(`${result.processed} changed${skipped > 0 ? `, ${skipped} skipped` : ''}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  // After an action the rows are deselected, but its result stays visible until the next action.
  if (ids.length === 0 && !message && !error) return null;

  const options = orderTree(categories.filter((c) => c.type === 'custom' && !c.archived));

  return (
    <div
      className="mb-4 grid gap-2 rounded-lg bg-card p-3 shadow-xs ring ring-border"
      role="group"
      aria-label="Actions for selected transactions"
    >
      <div className="flex flex-wrap items-center gap-2">
        {ids.length > 0 && <span className="text-sm font-medium">{ids.length} selected</span>}
        {ids.length === 0 ? null : trashed ? (
          confirmingDelete ? (
            <>
              <span className="text-sm">Delete {ids.length} permanently? This cannot be undone.</span>
              <Button variant="destructive" size="sm" disabled={pending} onClick={() => run('bulk-delete', {})}>
                Confirm delete
              </Button>
              <Button variant="outline" size="sm" onClick={() => setConfirmingDelete(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="sm" disabled={pending} onClick={() => run('bulk-restore', {})}>
                Restore selected
              </Button>
              <Button variant="outline" size="sm" onClick={() => setConfirmingDelete(true)}>
                Delete permanently
              </Button>
            </>
          )
        ) : (
          <>
            <label htmlFor={`${id}-category`} className="text-sm">
              Category
            </label>
            {/* The select's wrapper fills its parent; this box shrinks it to the select's own width. */}
            <div className="w-fit max-w-full">
              <NativeSelect
                id={`${id}-category`}
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <NativeSelectOption value="">No category</NativeSelectOption>
                {options.map(({ item }) => (
                  <NativeSelectOption key={item.id} value={item.id}>
                    {categoryPath(item.id, categories)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => run('bulk-update', { categoryId: categoryId || null })}
            >
              Set category
            </Button>
            <Button variant="outline" size="sm" disabled={pending} onClick={() => run('bulk-trash', {})}>
              Trash selected
            </Button>
          </>
        )}
      </div>
      <FormError message={error} />
      {message && (
        <p role="status" className="text-sm text-muted-foreground">
          {message}
        </p>
      )}
    </div>
  );
}
