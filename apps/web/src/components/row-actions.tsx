import { MoreHorizontal } from 'lucide-react';
import { useRef } from 'react';
import { Button } from '~/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';

export interface RowAction {
  label: string;
  onSelect: () => void;
  /** Destructive items are set apart by a separator and the destructive colour (the label still names the effect). */
  destructive?: boolean;
}

/** Row actions of a table in one menu. `label` names the row, so the trigger reads "Actions for ...". */
export function RowActions({ label, actions }: { label: string; actions: RowAction[] }) {
  // Focus returns to the trigger when the menu is dismissed, but not when an action opened a dialog that took focus.
  const picked = useRef(false);
  const choose = (action: RowAction) => {
    picked.current = true;
    action.onSelect();
  };
  if (actions.length === 0) return null;
  const safe = actions.filter((action) => !action.destructive);
  const risky = actions.filter((action) => action.destructive);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${label}`}>
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          if (picked.current) event.preventDefault();
          picked.current = false;
        }}
      >
        {safe.map((action) => (
          <DropdownMenuItem key={action.label} onSelect={() => choose(action)}>
            {action.label}
          </DropdownMenuItem>
        ))}
        {safe.length > 0 && risky.length > 0 && <DropdownMenuSeparator />}
        {risky.map((action) => (
          <DropdownMenuItem key={action.label} variant="destructive" onSelect={() => choose(action)}>
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
