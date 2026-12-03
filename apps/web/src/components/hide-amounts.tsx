import { Eye, EyeOff } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { ICON_BUTTON, SidebarTip, useInRail } from '~/components/sidebar-parts';
import { Button } from '~/components/ui/button';
import { updateSidebarCookie } from '~/lib/sidebar-state';
import { cn } from '~/lib/utils';

interface HideAmounts {
  hidden: boolean;
  setHidden: (next: boolean) => void;
}

/** Outside a provider (the sign-in pages) amounts show and a change does nothing. */
const HideAmountsContext = createContext<HideAmounts>({ hidden: false, setHidden: () => {} });

/**
 * Holds "Hide amounts" for the app shell. The starting value comes from the `mt_sidebar` cookie, so the server
 * renders the same masked state; a change is written back to it.
 */
export function HideAmountsProvider({ initialHidden, children }: { initialHidden: boolean; children: ReactNode }) {
  const [hidden, setHiddenState] = useState(initialHidden);
  const setHidden = useCallback((next: boolean) => {
    setHiddenState(next);
    updateSidebarCookie({ amountsHidden: next });
  }, []);
  const value = useMemo(() => ({ hidden, setHidden }), [hidden, setHidden]);
  return <HideAmountsContext.Provider value={value}>{children}</HideAmountsContext.Provider>;
}

export function useHideAmounts(): HideAmounts {
  return useContext(HideAmountsContext);
}

/** Whether amounts are hidden right now. */
export function useAmountsHidden(): boolean {
  return useContext(HideAmountsContext).hidden;
}

const ALWAYS_SHOWN: HideAmounts = { hidden: false, setHidden: () => {} };

/**
 * Shows the amounts inside it even while amounts are hidden, for a figure the user is working with in an editor.
 * Used only for "Left to assign" in the splits editor; `test/amount-output.test.ts` keeps it that way.
 */
export function AmountsShown({ children }: { children: ReactNode }) {
  return <HideAmountsContext.Provider value={ALWAYS_SHOWN}>{children}</HideAmountsContext.Provider>;
}

/**
 * The eye button in the sidebar footer. The icon shows the current state (`Eye` while amounts show, `EyeOff` while
 * hidden); the name and tooltip say what a click does. No `aria-pressed`: the name already carries the state. In the
 * icon rail it is a 36px square like the other rail buttons, with its tooltip on the right.
 */
export function HideAmountsButton() {
  const { hidden, setHidden } = useHideAmounts();
  const inRail = useInRail();
  const label = hidden ? 'Show amounts' : 'Hide amounts';
  return (
    <SidebarTip label={label} side={inRail ? 'right' : undefined}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        className={cn(
          ICON_BUTTON,
          'group-data-[collapsible=icon]:size-9 pointer-coarse:group-data-[collapsible=icon]:size-11',
        )}
        onClick={() => setHidden(!hidden)}
      >
        {hidden ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
    </SidebarTip>
  );
}
