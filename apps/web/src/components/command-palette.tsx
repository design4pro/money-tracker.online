import { useNavigate } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NAV_ITEMS } from '~/components/app-sidebar';
import { Button } from '~/components/ui/button';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '~/components/ui/command';

import type { AccountDto } from '@mt/shared';

/** Jump-to palette opened with Ctrl/Cmd+K or its button; cmdk filters, moves with the arrow keys and runs on Enter. */
export function CommandPalette({ accounts }: { accounts: AccountDto[] }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const run = (go: () => void) => {
    setOpen(false);
    go();
  };

  return (
    <>
      <Button variant="outline" size="sm" aria-keyshortcuts="Control+K Meta+K" onClick={() => setOpen(true)}>
        <Search aria-hidden="true" />
        Search
        <kbd className="ml-2 font-mono text-xs text-muted-foreground max-md:hidden">Ctrl K</kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} title="Search" description="Jump to a page or an account.">
        <CommandInput placeholder="Search pages and accounts" aria-label="Search pages and accounts" />
        <CommandList>
          <CommandEmpty>No matches.</CommandEmpty>
          <CommandGroup heading="Pages">
            {NAV_ITEMS.map(({ to, label }) => (
              <CommandItem key={to} onSelect={() => run(() => void navigate({ to }))}>
                Go to {label}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Accounts">
            {accounts
              .filter((account) => account.status === 'active')
              .map((account) => (
                <CommandItem
                  key={account.id}
                  onSelect={() => run(() => void navigate({ to: '/transactions', search: { accountId: account.id } }))}
                >
                  Transactions of {account.name}
                </CommandItem>
              ))}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}
