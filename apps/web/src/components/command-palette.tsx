import { useNavigate } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NAV_ITEMS } from '~/components/app-sidebar';
import { Button } from '~/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '~/components/ui/dialog';
import { Input } from '~/components/ui/input';

import type { AccountDto } from '@mt/shared';

interface Command {
  label: string;
  go: () => void;
}

/**
 * Jump-to palette opened with Ctrl/Cmd+K or its button. It is a dialog with a search field and a list of buttons,
 * so it works with Tab and Enter and needs no custom widget semantics. Enter runs the first match.
 */
export function CommandPalette({ accounts }: { accounts: AccountDto[] }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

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

  const commands: Command[] = [
    ...NAV_ITEMS.map(({ to, label }) => ({ label: `Go to ${label}`, go: () => void navigate({ to }) })),
    ...accounts
      .filter((account) => account.status === 'active')
      .map((account) => ({
        label: `Transactions of ${account.name}`,
        go: () => void navigate({ to: '/transactions', search: { accountId: account.id } }),
      })),
  ];
  const matches = commands.filter((command) => command.label.toLowerCase().includes(query.trim().toLowerCase()));

  const run = (command: Command) => {
    setOpen(false);
    setQuery('');
    command.go();
  };

  return (
    <>
      <Button variant="outline" size="sm" aria-keyshortcuts="Control+K Meta+K" onClick={() => setOpen(true)}>
        <Search aria-hidden="true" />
        Search
        <kbd className="ml-2 font-mono text-xs text-muted-foreground">Ctrl K</kbd>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Search</DialogTitle>
          <Input
            aria-label="Search pages and accounts"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && matches[0]) run(matches[0]);
            }}
          />
          <ul className="grid max-h-72 gap-0.5 overflow-y-auto">
            {matches.map((command) => (
              <li key={command.label}>
                <button
                  type="button"
                  className="flex min-h-8 w-full items-center rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
                  onClick={() => run(command)}
                >
                  {command.label}
                </button>
              </li>
            ))}
          </ul>
          <p role="status" className="text-sm text-muted-foreground">
            {matches.length === 0 ? 'No matches.' : `${matches.length} results`}
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
