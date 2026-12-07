import { useRouter } from '@tanstack/react-router';
import { ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '~/components/ui/button';
import { Label } from '~/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '~/components/ui/sheet';
import { Switch } from '~/components/ui/switch';
import { useIsMobile } from '~/hooks/use-mobile';
import { apiSend } from '~/lib/api-client';
import {
  DASHBOARD_WIDGETS,
  move,
  saveBlocker,
  setVisible,
  toPreference,
  type DashboardWidgetId,
  type ResolvedLayout,
} from '~/lib/dashboard-layout';
import { cn } from '~/lib/utils';

const TITLES = new Map(DASHBOARD_WIDGETS.map(({ id, title }) => [id, title]));
const titleOf = (id: DashboardWidgetId) => TITLES.get(id) ?? id;

/**
 * The dashboard header's "Customize" button and its sheet: bottom on phones, right from 768px. The sheet edits a
 * draft of `layout` (a switch and "Move up" and "Move down" per widget) while the grid behind it stays as it is. Save
 * stores the draft as the preference `dashboardLayout`; Cancel and Escape throw it away. "Reset to default" (only
 * while a layout is `stored`) stores `null`. Either closes the sheet and reloads the page data; a failure keeps the
 * sheet and its draft and shows a toast. Save is off, with the reason, when nothing changed or every widget is off.
 */
export function DashboardCustomize({
  layout,
  stored,
  className,
}: {
  layout: ResolvedLayout;
  /** A layout is stored, so there is something to reset. */
  stored: boolean;
  className?: string;
}) {
  const router = useRouter();
  const mobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(layout);
  const [saving, setSaving] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const baseId = useId();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const refocus = useRef<{ id: DashboardWidgetId; direction: -1 | 1 } | null>(null);

  // Moving a row reorders its DOM node, which drops focus, so focus goes back to the button that was pressed, or to
  // the row's other move button when the row reached the top or the bottom and the pressed one is now disabled.
  useLayoutEffect(() => {
    const target = refocus.current;
    refocus.current = null;
    if (!target) return;
    const index = draft.findIndex(({ id }) => id === target.id);
    const blocked = target.direction === -1 ? index === 0 : index === draft.length - 1;
    const direction = blocked ? -target.direction : target.direction;
    buttons.current.get(`${target.id}:${direction}`)?.focus();
  }, [draft]);

  const show = () => {
    setDraft(layout);
    setAnnouncement('');
    setOpen(true);
  };
  const close = () => !saving && setOpen(false);

  const store = async (dashboardLayout: ReturnType<typeof toPreference> | null) => {
    setSaving(true);
    try {
      await apiSend('PATCH', '/api/settings/preferences', { dashboardLayout });
      setOpen(false);
      await router.invalidate({ sync: true });
    } catch {
      toast.error('Could not save the dashboard layout. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const moveRow = (id: DashboardWidgetId, direction: -1 | 1) => {
    const next = move(draft, id, direction);
    if (next === draft) return;
    refocus.current = { id, direction };
    setDraft(next);
    setAnnouncement(
      `${titleOf(id)} moved to position ${next.findIndex((widget) => widget.id === id) + 1} of ${next.length}.`,
    );
  };

  const blocker = saveBlocker(layout, draft);
  const blockerId = `${baseId}-blocker`;

  return (
    <Sheet open={open} onOpenChange={(next) => (next ? show() : close())}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" className={className}>
          <SlidersHorizontal aria-hidden="true" />
          Customize
        </Button>
      </SheetTrigger>
      <SheetContent
        side={mobile ? 'bottom' : 'right'}
        className={cn('gap-0 overflow-y-auto', mobile && 'max-h-[92dvh] rounded-t-xl')}
      >
        <SheetHeader className="pr-12">
          <SheetTitle className="font-heading text-lg">Customize dashboard</SheetTitle>
          <SheetDescription>Choose which widgets show and in what order.</SheetDescription>
        </SheetHeader>
        <div className="grid gap-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <ol
            aria-label="Widgets"
            className="grid max-h-[min(28rem,55dvh)] scroll-py-2 overflow-y-auto overscroll-contain rounded-lg border px-3 py-2"
          >
            {draft.map(({ id, visible }, index) => {
              const title = titleOf(id);
              const switchId = `${baseId}-${id}`;
              return (
                <li key={id} className="flex min-h-9 items-center gap-2 pointer-coarse:min-h-11">
                  <Switch
                    id={switchId}
                    size="sm"
                    checked={visible}
                    disabled={saving}
                    onCheckedChange={(on) => setDraft((current) => setVisible(current, id, on))}
                  />
                  <Label htmlFor={switchId} className="min-w-0 flex-1 self-stretch py-1 leading-snug wrap-anywhere">
                    {title}
                  </Label>
                  {([-1, 1] as const).map((direction) => {
                    const Icon = direction === -1 ? ChevronUp : ChevronDown;
                    const edge = direction === -1 ? index === 0 : index === draft.length - 1;
                    return (
                      <Button
                        key={direction}
                        ref={(node) => {
                          if (node) buttons.current.set(`${id}:${direction}`, node);
                          else buttons.current.delete(`${id}:${direction}`);
                        }}
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move ${title} ${direction === -1 ? 'up' : 'down'}`}
                        disabled={saving || edge}
                        onClick={() => moveRow(id, direction)}
                      >
                        <Icon aria-hidden="true" />
                      </Button>
                    );
                  })}
                </li>
              );
            })}
          </ol>
          <p role="status" aria-live="polite" className="sr-only">
            {announcement}
          </p>
          {blocker && (
            <p id={blockerId} className="text-sm text-muted-foreground">
              {blocker}
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-2">
            <Button
              type="button"
              disabled={saving || blocker !== null}
              aria-describedby={blocker ? blockerId : undefined}
              onClick={() => void store(toPreference(draft))}
            >
              Save
            </Button>
            <Button type="button" variant="outline" disabled={saving} onClick={close}>
              Cancel
            </Button>
            {stored && (
              <Button
                type="button"
                variant="outline"
                className="sm:ml-auto"
                disabled={saving}
                onClick={() => void store(null)}
              >
                Reset to default
              </Button>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
