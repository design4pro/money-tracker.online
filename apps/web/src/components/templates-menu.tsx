import { Bookmark, ChevronDown } from 'lucide-react';
import { useRef, type RefObject } from 'react';
import { Button } from '~/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';

import type { TransactionTemplateDto } from '@mt/shared';

/**
 * The "Templates" menu above the New transaction form: one item per template (picking it fills the form), then
 * "Save as template…" and, once a template is applied, `Update "{name}"`. The button shows the applied template's name.
 * `status` is a live region, so a screen reader hears what a pick did. Picking a template does not give focus back to
 * the button: once the menu has closed, `onApplied` moves it into the form. The other items leave it on the button,
 * which is where the "Save as template" dialog returns it (`triggerRef`).
 */
export function TemplatesMenu({
  templates,
  applied,
  status,
  triggerRef,
  onApply,
  onApplied,
  onSave,
  onUpdate,
}: {
  templates: TransactionTemplateDto[];
  applied: TransactionTemplateDto | undefined;
  status: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onApply: (template: TransactionTemplateDto) => void;
  onApplied: () => void;
  onSave: () => void;
  onUpdate: (template: TransactionTemplateDto) => void;
}) {
  const applying = useRef(false);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant="outline"
            size="sm"
            aria-label={applied ? `Templates, ${applied.name}` : undefined}
            className="max-w-full"
          >
            <Bookmark aria-hidden="true" />
            <span className="truncate">{applied ? applied.name : 'Templates'}</span>
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="max-w-[min(20rem,calc(100vw-2rem))] min-w-52"
          onCloseAutoFocus={(event) => {
            if (!applying.current) return;
            applying.current = false;
            event.preventDefault();
            onApplied();
          }}
        >
          {templates.length === 0 ? (
            <DropdownMenuLabel className="font-normal text-muted-foreground">
              No templates yet. Fill the form and choose Save as template.
            </DropdownMenuLabel>
          ) : (
            templates.map((template) => (
              <DropdownMenuItem
                key={template.id}
                onSelect={() => {
                  applying.current = true;
                  onApply(template);
                }}
                className="pointer-coarse:min-h-11"
              >
                <span className="truncate">{template.name}</span>
              </DropdownMenuItem>
            ))
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onSave} className="pointer-coarse:min-h-11">
            Save as template…
          </DropdownMenuItem>
          {applied && (
            <DropdownMenuItem onSelect={() => onUpdate(applied)} className="pointer-coarse:min-h-11">
              <span className="truncate">Update &quot;{applied.name}&quot;</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <p role="status" className="text-sm text-muted-foreground">
        {status}
      </p>
    </div>
  );
}
