import { useRouter } from '@tanstack/react-router';
import { ListChecks } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { FormDialog } from '~/components/form-dialog';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { Label } from '~/components/ui/label';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { apiSend } from '~/lib/api-client';
import { canSave, inTreeOrder, pickerTree, toggle } from '~/lib/watchlist-picker';

import type { CategoryDto, CategoryMonthlyDto } from '@mt/shared';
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
  const hintId = useId();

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
      await router.invalidate();
    } catch {
      toast.error('Could not save the watched categories. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const changed = canSave(opening, ticked);
  const full = ticked.length >= MAX_WATCHED_CATEGORIES;
  const hint =
    ticked.length === 0
      ? 'Choose at least one category to save.'
      : changed
        ? full
          ? `Limit reached: ${MAX_WATCHED_CATEGORIES} categories.`
          : null
        : 'Change the selection to save.';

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
          <p className="text-sm font-medium" aria-live="polite">
            {ticked.length} of {MAX_WATCHED_CATEGORIES} selected
          </p>
          {tree.length === 0 ? (
            <p className="text-sm text-muted-foreground">There are no categories yet.</p>
          ) : (
            <ul
              aria-label="Categories"
              className="grid max-h-[min(24rem,50dvh)] gap-1 overflow-y-auto rounded-md border p-2"
            >
              {tree.map(({ item, depth }) => {
                const checked = ticked.includes(item.id);
                const id = `${hintId}-${item.id}`;
                return (
                  <li key={item.id} style={{ paddingInlineStart: `${(depth - 1) * 1.25}rem` }}>
                    <div className="flex items-center gap-2 py-1">
                      <Checkbox
                        id={id}
                        checked={checked}
                        disabled={saving || (full && !checked)}
                        onCheckedChange={() => setTicked((current) => toggle(current, item.id))}
                      />
                      <Label htmlFor={id} className="min-w-0 flex-1 wrap-anywhere">
                        {item.name}
                        {item.archived && <span className="text-muted-foreground"> (archived)</span>}
                      </Label>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {hint && (
            <p id={hintId} className="text-sm text-muted-foreground">
              {hint}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {monthly.selection === 'chosen' && (
              <Button type="button" variant="ghost" disabled={saving} onClick={() => void save(null)}>
                Reset to top categories
              </Button>
            )}
            <div className="ml-auto flex gap-2">
              <Button type="button" variant="outline" disabled={saving} onClick={close}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={saving || !changed}
                aria-describedby={hint ? hintId : undefined}
                onClick={() => void save(inTreeOrder(ticked, tree))}
              >
                Save
              </Button>
            </div>
          </div>
        </div>
      </FormDialog>
    </>
  );
}
