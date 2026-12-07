import { useRouter } from '@tanstack/react-router';
import { ListChecks } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { FormDialog } from '~/components/form-dialog';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { Label } from '~/components/ui/label';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { apiSend } from '~/lib/api-client';
import { cn } from '~/lib/utils';
import { canSave, inTreeOrder, pickerTree, toggle } from '~/lib/watchlist-picker';

import { categoryPath, type CategoryDto, type CategoryMonthlyDto } from '@mt/shared';
import { MAX_WATCHED_CATEGORIES } from '@mt/shared/preferences';

/**
 * The widget's "Choose categories" action: a dialog with the user's categories as a tree of checkboxes, at most
 * {@link MAX_WATCHED_CATEGORIES} ticked. It opens with what the widget shows ticked. Save stores the ticked categories
 * in tree order as the preference `watchedCategoryIds`; "Reset to top categories" (only while the user has chosen)
 * stores `null`, so the server picks again. Either closes the dialog and reloads the page data; a failure keeps the
 * dialog and its ticks and shows a toast.
 */
export function CategoriesWatchlistPicker({
  monthly,
  categories,
}: {
  monthly: CategoryMonthlyDto;
  categories: CategoryDto[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [ticked, setTicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const opening = useMemo(() => monthly.categories.map(({ categoryId }) => categoryId), [monthly]);
  const tree = useMemo(() => pickerTree(categories, opening), [categories, opening]);
  const baseId = useId();

  const show = () => {
    setTicked(opening);
    setOpen(true);
  };
  const close = () => !saving && setOpen(false);

  const save = async (watchedCategoryIds: string[] | null) => {
    setSaving(true);
    try {
      await apiSend('PATCH', '/api/settings/preferences', { watchedCategoryIds });
      setOpen(false);
      await router.invalidate({ sync: true });
    } catch {
      toast.error('Could not save the watched categories. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const changed = canSave(opening, ticked);
  const full = ticked.length >= MAX_WATCHED_CATEGORIES;
  const saveHint =
    ticked.length === 0 ? 'Choose at least one category to save.' : changed ? null : 'Change the selection to save.';
  const limitId = `${baseId}-limit`;
  const saveHintId = `${baseId}-save-hint`;

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Choose categories" onClick={show}>
            <ListChecks aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Choose categories</TooltipContent>
      </Tooltip>
      <FormDialog
        open={open}
        onClose={close}
        title="Choose categories"
        description="The watchlist follows these categories. A subcategory's spending counts in its parent unless it is ticked too."
      >
        <div className="grid gap-4">
          <p className="text-sm font-medium tabular-nums" aria-live="polite">
            {ticked.length} of {MAX_WATCHED_CATEGORIES} selected
            {/* The visible reason sits below the list; this says it when the count reaches the limit. */}
            {full && <span className="sr-only">. Limit reached.</span>}
          </p>
          {tree.length === 0 ? (
            <p className="text-sm text-muted-foreground">There are no categories yet.</p>
          ) : (
            <ul
              aria-label="Categories"
              className="grid max-h-[min(24rem,50dvh)] scroll-py-2 overflow-y-auto overscroll-contain rounded-lg border px-3 py-2"
            >
              {tree.map(({ item, depth }) => {
                const checked = ticked.includes(item.id);
                const id = `${baseId}-${item.id}`;
                const off = full && !checked;
                const mark = item.archived ? 'Archived' : item.type === 'internal' ? 'Internal' : null;
                const markId = `${id}-mark`;
                // A child whose parent is not offered stands at the root, so it names its parent too.
                const name = depth === 1 && item.parentId ? categoryPath(item.id, categories) : item.name;
                return (
                  <li key={item.id} style={{ paddingInlineStart: `${(depth - 1) * 1.5}rem` }}>
                    <div className="flex min-h-9 items-center gap-2 pointer-coarse:min-h-11">
                      <Checkbox
                        id={id}
                        checked={checked}
                        disabled={saving || off}
                        aria-describedby={[mark && markId, off && limitId].filter(Boolean).join(' ') || undefined}
                        onCheckedChange={() => setTicked((current) => toggle(current, item.id))}
                      />
                      <Label
                        htmlFor={id}
                        className={cn(
                          'min-w-0 flex-1 self-stretch py-1 leading-snug wrap-anywhere',
                          depth > 1 && 'font-normal',
                        )}
                      >
                        {name}
                      </Label>
                      {mark && (
                        <Badge id={markId} variant="secondary">
                          {mark}
                        </Badge>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {/*
            Below the list, so a line that comes and goes never moves the box under the pointer. At the limit it says
            why the other boxes are off; each of them points to it with aria-describedby.
          */}
          {(full || saveHint) && (
            <div className="grid gap-1 text-sm text-muted-foreground">
              {full && (
                <p id={limitId}>Limit reached: {MAX_WATCHED_CATEGORIES} categories. Untick one to choose another.</p>
              )}
              {saveHint && <p id={saveHintId}>{saveHint}</p>}
            </div>
          )}
          <div className="flex flex-wrap gap-2 pt-2">
            <Button
              type="button"
              disabled={saving || !changed}
              aria-describedby={saveHint ? saveHintId : undefined}
              onClick={() => void save(inTreeOrder(ticked, tree))}
            >
              Save
            </Button>
            <Button type="button" variant="outline" disabled={saving} onClick={close}>
              Cancel
            </Button>
            {monthly.selection === 'chosen' && (
              <Button
                type="button"
                variant="outline"
                className="sm:ml-auto"
                disabled={saving}
                onClick={() => void save(null)}
              >
                Reset to top categories
              </Button>
            )}
          </div>
        </div>
      </FormDialog>
    </>
  );
}
