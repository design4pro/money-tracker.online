import { Ellipsis, type LucideIcon } from 'lucide-react';
import { useRef, type ReactNode, type RefObject } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '~/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
import { useDialogEscape } from '~/hooks/use-dialog-escape';
import { useReturnFocus } from '~/hooks/use-return-focus';
import { cn } from '~/lib/utils';

export interface RowAction {
  /** Visible text of the menu item, such as "Archive". */
  label: string;
  onSelect: () => void;
  icon?: LucideIcon;
  destructive?: boolean;
  disabled?: boolean;
}

/**
 * The one pattern for actions on a row: the most frequent action as an icon button, the rest in a "…" menu, with
 * destructive items last behind a separator. `name` completes the accessible names, e.g. "transaction Coffee".
 *
 * With `collapse`, the menu also lists the primary action first, and inside an `@container` narrower than 48rem
 * (the list layout) the icon button steps aside, so a phone row keeps a single 44px trigger.
 */
export function RowActions({
  name,
  primary,
  items = [],
  collapse = false,
}: {
  name: string;
  primary?: { label: string; icon: LucideIcon; onSelect: () => void; disabled?: boolean };
  items?: RowAction[];
  collapse?: boolean;
}) {
  // Focus returns to the trigger when the menu is dismissed, but not when an item opened a dialog that took focus.
  const picked = useRef(false);
  const folds = collapse && primary !== undefined && items.length > 0;
  const regular = [...(folds && primary ? [primary as RowAction] : []), ...items].filter((item) => !item.destructive);
  const destructive = items.filter((item) => item.destructive);
  return (
    <div className="flex items-center justify-end gap-0.5">
      {primary && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`${primary.label} ${name}`}
          title={primary.label}
          className={cn(folds && '@max-3xl:hidden')}
          disabled={primary.disabled}
          onClick={primary.onSelect}
        >
          <primary.icon aria-hidden="true" />
        </Button>
      )}
      {items.length > 0 && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${name}`} title="More actions">
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="min-w-44"
            onCloseAutoFocus={(event) => {
              if (picked.current) event.preventDefault();
              picked.current = false;
            }}
          >
            {regular.map((item) => (
              <MenuItem key={item.label} item={item} onPick={() => (picked.current = true)} />
            ))}
            {regular.length > 0 && destructive.length > 0 && <DropdownMenuSeparator />}
            {destructive.map((item) => (
              <MenuItem key={item.label} item={item} onPick={() => (picked.current = true)} />
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

function MenuItem({ item, onPick }: { item: RowAction; onPick: () => void }) {
  const Icon = item.icon;
  return (
    <DropdownMenuItem
      variant={item.destructive ? 'destructive' : 'default'}
      disabled={item.disabled}
      onSelect={() => {
        onPick();
        item.onSelect();
      }}
      className="pointer-coarse:min-h-11"
    >
      {Icon && <Icon aria-hidden="true" />}
      {item.label}
    </DropdownMenuItem>
  );
}

/**
 * Asks before an action that cannot be undone. The confirm button names the action, e.g. "Delete payee".
 * A failed action keeps the dialog open and shows `error` inside it, because the page behind the dialog is hidden.
 * Focus starts on "Cancel", so a stray Enter never confirms. On close, focus goes back to what opened it, as in
 * `FormDialog`. If that is gone or disabled by then, focus goes to `returnFocus`.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  pending = false,
  error = null,
  returnFocus,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  pending?: boolean;
  error?: string | null;
  /** Where focus goes on close when the opener is gone (a row the action removed) or disabled. */
  returnFocus?: RefObject<HTMLElement | null>;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const onCloseAutoFocus = useReturnFocus(open, returnFocus);
  const cancel = useRef<HTMLButtonElement>(null);
  const escape = useDialogEscape(onCancel);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent
        className="sm:max-w-md"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancel.current?.focus();
        }}
        onCloseAutoFocus={onCloseAutoFocus}
        {...escape}
        {...(children ? {} : { 'aria-describedby': undefined })}
      >
        <DialogTitle className="pr-10 font-heading text-lg font-semibold wrap-anywhere">{title}</DialogTitle>
        {children && <DialogDescription asChild>{<div className="grid gap-2">{children}</div>}</DialogDescription>}
        <FormError message={error} />
        <DialogFooter>
          <Button ref={cancel} variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          {/* `aria-disabled`, because a disabled button drops focus, which a failed action would leave on the page. */}
          <Button
            variant="destructive"
            aria-disabled={pending}
            className="aria-disabled:opacity-50"
            onClick={() => {
              if (!pending) onConfirm();
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
