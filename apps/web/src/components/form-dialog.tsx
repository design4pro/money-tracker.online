import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '~/components/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '~/components/ui/sheet';
import { useIsMobile } from '~/hooks/use-mobile';
import { cn } from '~/lib/utils';

/**
 * The frame for an "Add" or "Edit" form: a centred dialog from 768px, a sheet from the bottom edge on phones.
 * Closing it (Escape, the close button, a click outside) calls `onClose`. On opening, focus goes to the first field,
 * unless the form inside has already moved it (the edit form focuses the amount).
 */
export function FormDialog({
  open,
  onClose,
  title,
  description,
  wide = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  /** For forms with many fields side by side. */
  wide?: boolean;
  children: ReactNode;
}) {
  const mobile = useIsMobile();
  const onOpenChange = (next: boolean) => !next && onClose();

  if (mobile) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] gap-0 overflow-y-auto rounded-t-xl px-4 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          {...(description ? {} : { 'aria-describedby': undefined })}
        >
          <SheetTitle className="mb-1 pr-12 font-heading text-lg font-semibold">{title}</SheetTitle>
          {description && <SheetDescription className="mb-4">{description}</SheetDescription>}
          <div className={cn(!description && 'mt-4')}>{children}</div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}
        {...(description ? {} : { 'aria-describedby': undefined })}
      >
        <DialogTitle className="pr-10 font-heading text-lg font-semibold">{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
        {children}
      </DialogContent>
    </Dialog>
  );
}
