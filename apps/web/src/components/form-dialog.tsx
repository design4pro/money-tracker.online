import type { ReactNode, RefObject } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '~/components/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '~/components/ui/sheet';
import { useDialogEscape } from '~/hooks/use-dialog-escape';
import { useIsMobile } from '~/hooks/use-mobile';
import { useReturnFocus } from '~/hooks/use-return-focus';
import { cn } from '~/lib/utils';

/**
 * The frame for an "Add" or "Edit" form: a centred dialog from 768px, a sheet from the bottom edge on phones. With
 * `anchor="top"` the dialog hangs from a fixed distance below the top edge instead, for a form whose fields come and
 * go: it grows downwards, so the fields above a new one stay put.
 * Closing it (Escape, the close button, a click outside) calls `onClose`. On opening, focus goes to the first field,
 * unless the form inside has already moved it (the edit form focuses the amount) or `onOpenAutoFocus` moves it. On closing, focus goes back to
 * what opened it: the button, or for a row menu item, the row's "…" button. If that is gone or disabled by then, focus
 * goes to `returnFocus`.
 */
export function FormDialog({
  open,
  onClose,
  title,
  description,
  wide = false,
  anchor = 'center',
  returnFocus,
  onOpenAutoFocus,
  onCloseAutoFocus,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  /** For forms with many fields side by side. */
  wide?: boolean;
  /** Where the dialog sits from 768px: centred, or a fixed distance below the top edge (`top`). */
  anchor?: 'center' | 'top';
  /** Where focus goes on close when the opener is gone or disabled, or when nothing had focus as the dialog opened. */
  returnFocus?: RefObject<HTMLElement | null>;
  /** Moves focus somewhere other than the first field when the dialog opens. */
  onOpenAutoFocus?: (event: Event) => void;
  /** Runs first on closing; calling `preventDefault` there means it moved focus itself. */
  onCloseAutoFocus?: (event: Event) => void;
  children: ReactNode;
}) {
  const mobile = useIsMobile();
  const onOpenChange = (next: boolean) => !next && onClose();
  const giveFocusBack = useReturnFocus(open, returnFocus);
  const handleCloseAutoFocus = (event: Event) => {
    onCloseAutoFocus?.(event);
    if (!event.defaultPrevented) giveFocusBack(event);
  };
  const escape = useDialogEscape(onClose);

  if (mobile) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] gap-0 overflow-y-auto rounded-t-xl px-4 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={handleCloseAutoFocus}
          {...escape}
          {...(description ? {} : { 'aria-describedby': undefined })}
        >
          <SheetTitle className="mb-1 pr-12 font-heading text-lg font-semibold wrap-anywhere">{title}</SheetTitle>
          {description && <SheetDescription className="mb-4">{description}</SheetDescription>}
          <div className={cn(!description && 'mt-4')}>{children}</div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          wide ? 'sm:max-w-3xl' : 'sm:max-w-lg',
          anchor === 'top' && 'top-[min(10dvh,6rem)] max-h-[calc(100dvh-min(10dvh,6rem)-1rem)] translate-y-0',
        )}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={handleCloseAutoFocus}
        {...escape}
        {...(description ? {} : { 'aria-describedby': undefined })}
      >
        <DialogTitle className="pr-10 font-heading text-lg font-semibold wrap-anywhere">{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
        {children}
      </DialogContent>
    </Dialog>
  );
}
