import { useRef, useState, type ReactNode } from 'react';
import { FormDialog } from '~/components/form-dialog';
import { TransferForm, TransferFormSkeleton } from '~/components/transfer-form';
import { apiGet } from '~/lib/api-client';

import type { AccountDto, TransferDto } from '@mt/shared';

/**
 * The "Edit transfer" dialog and the request that loads the transfer into it. `open` shows the dialog at once with a
 * placeholder, and the form replaces it when the transfer arrives. Closing the dialog before then drops the late
 * answer. If loading fails, the dialog closes, focus goes back to the opener, and `onError` gets the message for the
 * page to show above its list.
 */
export function useEditTransfer({
  accounts,
  onDone,
  onError,
  onUnlink,
}: {
  accounts: AccountDto[];
  onDone: () => void | Promise<void>;
  onError: (message: string) => void;
  /** The form's "Unlink" button; the page asks for confirmation on top of this dialog. */
  onUnlink?: (transferId: string) => void;
}): {
  /** `crossCurrency` says whether the form will ask for the amount received, so the placeholder has that field too. */
  open: (transferId: string, crossCurrency: boolean) => Promise<void>;
  close: () => void;
  dialog: ReactNode;
} {
  /** `transfer` is null while it loads. */
  const [editing, setEditing] = useState<{
    transferId: string;
    crossCurrency: boolean;
    transfer: TransferDto | null;
  } | null>(null);
  /** The transfer whose request is still running; closing the dialog clears it, so a late answer is dropped. */
  const loading = useRef<string | null>(null);

  const close = () => {
    loading.current = null;
    setEditing(null);
  };

  async function open(transferId: string, crossCurrency: boolean) {
    loading.current = transferId;
    setEditing({ transferId, crossCurrency, transfer: null });
    try {
      const transfer = await apiGet<TransferDto>(`/api/transfers/${transferId}`);
      if (loading.current !== transferId) return;
      loading.current = null;
      setEditing({ transferId, crossCurrency, transfer });
    } catch (e) {
      if (loading.current !== transferId) return;
      close();
      onError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    }
  }

  const dialog = (
    <FormDialog open={editing !== null} onClose={close} title="Edit transfer">
      {editing?.transfer ? (
        <TransferForm
          bare
          key={editing.transferId}
          accounts={accounts}
          transfer={editing.transfer}
          onDone={onDone}
          onCancel={close}
          onUnlink={onUnlink && (() => onUnlink(editing.transferId))}
        />
      ) : (
        <TransferFormSkeleton fields={editing?.crossCurrency ? 6 : 5} />
      )}
    </FormDialog>
  );

  return { open, close, dialog };
}
