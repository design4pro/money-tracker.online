import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '~/components/row-actions';
import { apiSend } from '~/lib/api-client';

/**
 * The confirmation for unlinking a transfer and the request it sends. A refused request keeps the dialog open with
 * the server's message. After a success the dialog closes and `onDone` reloads the page's data.
 */
export function useUnlinkTransfer({ onDone }: { onDone: () => void | Promise<void> }): {
  open: (transferId: string) => void;
  dialog: ReactNode;
} {
  const [transferId, setTransferId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = (id: string) => {
    setError(null);
    setTransferId(id);
  };

  async function unlink() {
    setError(null);
    setPending(true);
    try {
      await apiSend('POST', `/api/transfers/${transferId}/unlink`);
      setTransferId(null);
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  const dialog = (
    <ConfirmDialog
      open={transferId !== null}
      title="Unlink this transfer?"
      confirmLabel="Unlink transfer"
      pending={pending}
      error={error}
      onConfirm={() => void unlink()}
      onCancel={() => setTransferId(null)}
    >
      <p>The two transactions are kept as an ordinary expense and income, each with its own amount, date and note.</p>
    </ConfirmDialog>
  );

  return { open, dialog };
}
