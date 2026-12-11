import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '~/components/row-actions';
import { ApiError, apiSend } from '~/lib/api-client';
import { groupRefusalMessage } from '~/lib/transaction-groups';

import type { TransactionGroupDto } from '@mt/shared';

interface Removal {
  groupId: string;
  ids: string[];
}

/**
 * Takes transactions out of a group. A group that would be left with fewer than 2 is deleted, after a confirm. A
 * refusal goes to `onError`, or stays in the confirm when it is open; a success calls `onRemoved` with a sentence
 * that says what was done.
 */
export function useRemoveFromGroup({
  groups,
  onRemoved,
  onError,
}: {
  /** Names the group in the confirm. */
  groups: TransactionGroupDto[];
  onRemoved: (result: { message: string; dissolved: boolean }) => void | Promise<void>;
  onError: (message: string) => void;
}): { remove: (groupId: string, ids: string[]) => void; pending: boolean; dialog: ReactNode } {
  const [pending, setPending] = useState(false);
  // The removal that waits for the user to agree that the group goes.
  const [dissolving, setDissolving] = useState<Removal | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  async function send(removal: Removal, force: boolean) {
    setConfirmError(null);
    setPending(true);
    try {
      const result = await apiSend<{ dissolved?: true }>('POST', `/api/transaction-groups/${removal.groupId}/remove`, {
        transactionIds: removal.ids,
        ...(force ? { force: true } : {}),
      });
      setDissolving(null);
      const dissolved = result.dissolved === true;
      await onRemoved({
        message: dissolved ? 'Group deleted. Its transactions stay.' : 'Removed from the group.',
        dissolved,
      });
    } catch (e) {
      if (!force && e instanceof ApiError && e.code === 'group_would_dissolve') setDissolving(removal);
      else if (force) setConfirmError(groupRefusalMessage(e));
      else onError(groupRefusalMessage(e));
    } finally {
      setPending(false);
    }
  }

  const dialog = (
    <ConfirmDialog
      open={dissolving !== null}
      title={`Delete group "${groups.find((g) => g.id === dissolving?.groupId)?.name ?? ''}"?`}
      confirmLabel="Delete group"
      pending={pending}
      error={confirmError}
      onCancel={() => {
        setDissolving(null);
        setConfirmError(null);
      }}
      onConfirm={() => dissolving && void send(dissolving, true)}
    >
      <p>This leaves fewer than 2 transactions, so the group will be deleted. Its transactions stay.</p>
    </ConfirmDialog>
  );

  return { remove: (groupId, ids) => void send({ groupId, ids }, false), pending, dialog };
}
