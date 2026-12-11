import { useEffect, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '~/components/ui/button';
import { Toaster } from '~/components/ui/sonner';
import { apiSend } from '~/lib/api-client';
import { pairKey } from '~/lib/transfer-suggestions';

/** How long the toast offers Undo. Longer than a plain message, so there is time to get to it by keyboard. */
const UNDO_MS = 10_000;

const DISMISSALS = '/api/transfers/suggestions/dismissals';

/**
 * "Not a transfer" for a view that lists transfer suggestions inside a dialog or a sheet. `dismiss` tells the API to
 * stop suggesting a pair and shows a toast with Undo; `dismissed` holds the keys (`pairKey`) of the pairs to hide.
 *
 * The view renders `notice`, a status line that takes focus whenever the button that was pressed leaves the screen, and
 * `toaster` at its end. The toaster is the view's own: the app's one is outside the modal, where neither focus nor the
 * pointer can reach.
 *
 * Undo runs through `inTurn`, so a view can hold it until a request of its own is done.
 */
export function useNotATransfer(inTurn = (request: () => Promise<void>) => request()) {
  const toasterId = useId();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set<string>());
  const [message, setMessage] = useState({ text: '', count: 0 });
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const toasts = useRef(new Set<string | number>());

  const announce = (text: string) => setMessage(({ count }) => ({ text, count: count + 1 }));

  useEffect(() => {
    const notice = noticeRef.current;
    if (message.count === 0 || !notice) return;
    notice.focus();
    // A toaster that focus is leaving sends it back to where it came from, so the first call can be undone.
    if (document.activeElement !== notice) notice.focus();
  }, [message]);

  // An Undo that outlived its view would have nothing to bring the pair back into.
  useEffect(() => {
    const shown = toasts.current;
    return () => shown.forEach((id) => toast.dismiss(id));
  }, []);

  function offerUndo(show: typeof toast.error, title: string, expenseId: string, incomeId: string) {
    toasts.current.add(
      show(title, {
        toasterId,
        duration: UNDO_MS,
        action: { label: 'Undo', onClick: () => void inTurn(() => undo(expenseId, incomeId)) },
      }),
    );
  }

  async function undo(expenseId: string, incomeId: string) {
    try {
      await apiSend('DELETE', DISMISSALS, { expenseId, incomeId });
    } catch {
      announce('Could not undo.');
      offerUndo(toast.error, 'Could not undo.', expenseId, incomeId);
      return;
    }
    setDismissed((current) => {
      const next = new Set(current);
      next.delete(pairKey(expenseId, incomeId));
      return next;
    });
    announce('Match restored.');
  }

  async function dismiss(expenseId: string, incomeId: string) {
    await apiSend('POST', DISMISSALS, { expenseId, incomeId });
    setDismissed((current) => new Set(current).add(pairKey(expenseId, incomeId)));
    announce('Marked as not a transfer.');
    offerUndo(toast, 'Marked as not a transfer.', expenseId, incomeId);
  }

  return {
    dismissed,
    dismiss,
    announce,
    notice: (
      <p ref={noticeRef} role="status" tabIndex={-1} className="text-sm text-muted-foreground empty:sr-only">
        {message.text}
      </p>
    ),
    toaster: (
      <>
        {/* From 768px toasts come in at the bottom, which in a dialog is over its last lines: this keeps them clear. */}
        {dismissed.size > 0 && <div aria-hidden className="h-16 max-md:hidden" />}
        <Toaster id={toasterId} />
      </>
    ),
  };
}

/** The two answers to a suggested pair. `aria-disabled`, not `disabled`, so a button keeps focus while it works. */
export function SuggestionActions({
  linkLabel,
  dismissLabel,
  pending,
  onLink,
  onDismiss,
}: {
  linkLabel: string;
  dismissLabel: string;
  pending: boolean;
  onLink: () => void;
  onDismiss: () => void;
}) {
  const off = 'aria-disabled:cursor-default aria-disabled:opacity-50';
  return (
    <div className="grid justify-items-stretch gap-1">
      <Button variant="outline" className={off} aria-label={linkLabel} aria-disabled={pending} onClick={onLink}>
        Link
      </Button>
      <Button variant="ghost" className={off} aria-label={dismissLabel} aria-disabled={pending} onClick={onDismiss}>
        Not a transfer
      </Button>
    </div>
  );
}
