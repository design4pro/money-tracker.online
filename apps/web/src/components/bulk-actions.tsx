import { useId, useState } from 'react';
import { AddToGroupDialog } from '~/components/add-to-group-dialog';
import { AddToTrackerDialog } from '~/components/add-to-tracker-dialog';
import { FormError } from '~/components/form-error';
import { ConfirmDialog } from '~/components/row-actions';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { ApiError, apiSend } from '~/lib/api-client';
import { trackerRefusalMessage } from '~/lib/trackers';
import { groupRefusalMessage } from '~/lib/transaction-groups';
import { linkRefusal } from '~/lib/transfers';

import { categoryPath, orderTree } from '@mt/shared';
import type { CategoryDto, TrackerDto, TransactionDto, TransactionGroupDto } from '@mt/shared';

interface BulkResult {
  processed: number;
  skipped: string[];
}

interface Props {
  ids: string[];
  /** The ticked rows, which say whether two of them can be linked as a transfer. */
  rows?: TransactionDto[];
  /** The trash offers Restore and Delete permanently; the list offers Trash and Set category. */
  trashed?: boolean;
  categories: CategoryDto[];
  /** The user's groups, which "Add to group" offers. */
  groups?: TransactionGroupDto[];
  /** The group the list is filtered by: only then "Remove from group" is offered. */
  groupId?: string;
  /** The user's trackers, which "Add to tracker" offers. */
  trackers?: TrackerDto[];
  /** The tracker the list is filtered by: only then "Remove from tracker" is offered. */
  trackerId?: string;
  /** Called instead of `onDone` when removing the rows deleted their group, so the page can leave its filter. */
  onDissolved?: () => void | Promise<void>;
  onDone: () => void | Promise<void>;
}

/** Actions for the rows ticked in the table. Permanent deletion needs a second, explicit confirmation. */
export function BulkActions({
  ids,
  rows = [],
  trashed,
  categories,
  groups = [],
  groupId,
  trackers = [],
  trackerId,
  onDissolved,
  onDone,
}: Props) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');
  const [addingToGroup, setAddingToGroup] = useState(false);
  const [confirmingDissolve, setConfirmingDissolve] = useState(false);
  const [addingToTracker, setAddingToTracker] = useState(false);

  async function run(path: string, body: Record<string, unknown>) {
    setError(null);
    setMessage(null);
    setPending(true);
    try {
      const result = await apiSend<BulkResult>('POST', `/api/transactions/${path}`, { ids, ...body });
      setConfirmingDelete(false);
      await onDone();
      const skipped = result.skipped.length;
      // Only an update skips transfer legs; trash, restore and delete skip rows already in that state.
      const transferHint = path === 'bulk-update' ? ' Transfers are changed from the transfer itself.' : '';
      setMessage(
        skipped > 0
          ? `${result.processed} changed, ${skipped} skipped.${transferHint}`
          : `${result.processed} changed.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  /** Takes the ticked rows out of the filtered group; a group left with fewer than 2 rows is deleted after a confirm. */
  async function removeFromGroup(force = false) {
    setError(null);
    setMessage(null);
    setPending(true);
    try {
      const result = await apiSend<{ dissolved?: true }>('POST', `/api/transaction-groups/${groupId}/remove`, {
        transactionIds: ids,
        ...(force ? { force: true } : {}),
      });
      setConfirmingDissolve(false);
      await (result.dissolved ? (onDissolved ?? onDone) : onDone)();
      setMessage(result.dissolved ? 'Group deleted. Its transactions stay.' : 'Removed from the group.');
    } catch (e) {
      if (!force && e instanceof ApiError && e.code === 'group_would_dissolve') setConfirmingDissolve(true);
      else {
        setConfirmingDissolve(false);
        setError(groupRefusalMessage(e));
      }
    } finally {
      setPending(false);
    }
  }

  /** Takes the ticked rows out of the filtered tracker; auto-add then leaves them out too. */
  async function removeFromTracker() {
    setError(null);
    setMessage(null);
    setPending(true);
    try {
      await apiSend('POST', `/api/trackers/${trackerId}/remove`, { transactionIds: ids });
      await onDone();
      setMessage('Removed from the tracker.');
    } catch (e) {
      setError(trackerRefusalMessage(e));
    } finally {
      setPending(false);
    }
  }

  async function link([first, second]: [TransactionDto, TransactionDto]) {
    const [expense, income] = first.type === 'expense' ? [first, second] : [second, first];
    setError(null);
    setMessage(null);
    setPending(true);
    try {
      await apiSend('POST', '/api/transfers/link', { expenseId: expense.id, incomeId: income.id });
      await onDone();
      setMessage('Linked as a transfer.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  // After an action the rows are deselected, but its result stays visible until the next action.
  if (ids.length === 0 && !message && !error) return null;

  const options = orderTree(categories.filter((c) => c.type === 'custom' && !c.archived));
  const pair = ids.length === 2 && rows.length === 2 ? (rows as [TransactionDto, TransactionDto]) : null;
  const refusal = pair && linkRefusal(pair);

  return (
    <div
      className="mb-4 grid gap-2 rounded-lg bg-card p-3 shadow-xs ring ring-border"
      role="group"
      aria-label="Actions for selected transactions"
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* On a phone the count takes its own line, so it never reads as part of the "Category" label. */}
        {ids.length > 0 && (
          <span className="basis-full text-sm font-medium sm:mr-2 sm:basis-auto">{ids.length} selected</span>
        )}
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
            {/* The label stays next to its select. The select's wrapper fills its parent; the inner box shrinks it
                to the select's own width. */}
            <div className="flex max-w-full min-w-0 items-center gap-2">
              <label htmlFor={`${id}-category`} className="text-sm">
                Category
              </label>
              <div className="w-fit min-w-0">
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
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => run('bulk-update', { categoryId: categoryId || null })}
            >
              Set category
            </Button>
            {/* Field and its two buttons stay on one row on desktop; on a phone the group wraps as a whole. */}
            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <div className="flex max-w-full min-w-0 items-center gap-2">
                <label htmlFor={`${id}-note`} className="text-sm">
                  Note
                </label>
                <Input
                  id={`${id}-note`}
                  className="w-48 max-w-full"
                  maxLength={2048}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={pending || note.trim() === ''}
                onClick={() => run('bulk-update', { note: note.trim() })}
              >
                Set note
              </Button>
              <Button variant="outline" size="sm" disabled={pending} onClick={() => run('bulk-update', { note: null })}>
                Clear note
              </Button>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => run('bulk-update', { excludeFromStats: true })}
            >
              Exclude from statistics
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => run('bulk-update', { excludeFromStats: false })}
            >
              Include in statistics
            </Button>
            <Button variant="outline" size="sm" disabled={pending} onClick={() => setAddingToGroup(true)}>
              Add to group
            </Button>
            {groupId && (
              <Button variant="outline" size="sm" disabled={pending} onClick={() => void removeFromGroup()}>
                Remove from group
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={pending} onClick={() => setAddingToTracker(true)}>
              Add to tracker
            </Button>
            {trackerId && (
              <Button variant="outline" size="sm" disabled={pending} onClick={() => void removeFromTracker()}>
                Remove from tracker
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={pending} onClick={() => run('bulk-trash', {})}>
              Trash selected
            </Button>
            {/* Last, so ticking a second row moves none of the other actions. */}
            {pair && (
              <div className="flex max-w-full flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pending || refusal !== null}
                  aria-describedby={refusal ? `${id}-link-refusal` : undefined}
                  onClick={() => link(pair)}
                >
                  Link as transfer
                </Button>
                {refusal && (
                  <span id={`${id}-link-refusal`} className="text-sm text-muted-foreground">
                    {refusal}
                  </span>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <FormError message={error} />
      {message && (
        <p role="status" className="text-sm text-muted-foreground">
          {message}
        </p>
      )}
      <AddToGroupDialog
        open={addingToGroup}
        onClose={() => setAddingToGroup(false)}
        ids={ids}
        groups={groups}
        onAdded={async (text) => {
          await onDone();
          setMessage(text);
        }}
      />
      <AddToTrackerDialog
        open={addingToTracker}
        onClose={() => setAddingToTracker(false)}
        ids={ids}
        trackers={trackers}
        onAdded={async (text) => {
          await onDone();
          setMessage(text);
        }}
      />
      <ConfirmDialog
        open={confirmingDissolve}
        title={`Delete group "${groups.find((g) => g.id === groupId)?.name ?? ''}"?`}
        confirmLabel="Delete group"
        pending={pending}
        onCancel={() => setConfirmingDissolve(false)}
        onConfirm={() => void removeFromGroup(true)}
      >
        <p>This leaves fewer than 2 transactions, so the group will be deleted. Its transactions stay.</p>
      </ConfirmDialog>
    </div>
  );
}
