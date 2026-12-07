import { Link, useRouter, useRouterState } from '@tanstack/react-router';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import { apiGet, apiSend } from '~/lib/api-client';

import type { BaseCurrencyChangeDto, SettingsDto } from '@mt/shared';

const POLL_MS = 2000;

/** The API's code for why a change failed, in words for the reader; never the code itself. */
export function changeErrorMessage(code: string | undefined): string {
  if (code === 'revalue_failed') return 'Something went wrong while converting your accounts.';
  return 'Something went wrong. Try again.';
}

interface ChangeContext {
  /** The newest base currency change as this client last read it, or null when there is none. */
  status: BaseCurrencyChangeDto | null;
  /** Set when this tab started the change that is done now, so "Saved." is said only to the reader who watched. */
  finished: { skipped: number } | null;
  /** Saves `code` as the base currency. A refusal (409 while budget amounts exist) is thrown for the form to handle. */
  start: (code: string, clearBudgetAmounts?: boolean) => Promise<void>;
}

const Ctx = createContext<ChangeContext | null>(null);

export function useBaseCurrencyChange(): ChangeContext {
  const value = useContext(Ctx);
  if (!value) throw new Error('BaseCurrencyChangeProvider is missing');
  return value;
}

/**
 * Shares the base currency change with the app: the settings card and the alert on every other page. The status comes
 * from the page load (`initial`, read again on every navigation) and is polled every 2 s only while a change runs and
 * the tab is visible. When a running change ends, done or dropped, the page data is stale, so it is invalidated once.
 */
export function BaseCurrencyChangeProvider({
  initial,
  children,
}: {
  initial: BaseCurrencyChangeDto | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initial);
  const [finished, setFinished] = useState<ChangeContext['finished']>(null);
  // `startedAt` of the change this tab started, and a counter that makes a poll sent before a start void.
  const watched = useRef<string | null>(null);
  const epoch = useRef(0);
  const previous = useRef(initial);

  useEffect(() => setStatus(initial), [initial]);

  useEffect(() => {
    const before = previous.current;
    previous.current = status;
    if (before?.state !== 'running' || (status && status.state !== 'done')) return;
    void router.invalidate({ sync: false });
    if (status && watched.current === status.startedAt) setFinished({ skipped: status.skipped });
  }, [status, router]);

  const running = status?.state === 'running';
  const poll = useCallback(async () => {
    const sent = epoch.current;
    try {
      const settings = await apiGet<SettingsDto>('/api/settings');
      if (sent === epoch.current) setStatus(settings.baseCurrencyChange);
    } catch {
      // A failed poll changes nothing; the next one tries again.
    }
  }, []);

  useEffect(() => {
    if (!running) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const arm = () => {
      timer ??= setInterval(() => void poll(), POLL_MS);
    };
    const disarm = () => {
      clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => {
      if (document.hidden) {
        disarm();
      } else {
        void poll();
        arm();
      }
    };
    if (!document.hidden) arm();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disarm();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [running, poll]);

  const start = useCallback(
    async (code: string, clearBudgetAmounts = false) => {
      const next = await apiSend<BaseCurrencyChangeDto>('PUT', '/api/settings', {
        baseCurrencyCode: code,
        ...(clearBudgetAmounts && { clearBudgetAmounts: true }),
      });
      epoch.current++;
      watched.current = next.startedAt;
      setFinished(next.state === 'done' ? { skipped: next.skipped } : null);
      setStatus(next);
      // Nothing runs in the background for a 200, so the page data is stale now.
      if (next.state === 'done') void router.invalidate({ sync: false });
    },
    [router],
  );

  const value = useMemo(() => ({ status, finished, start }), [status, finished, start]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The alert on every page but Settings, whose card says the same in more room. Not shown once the change is done. */
export function BaseCurrencyChangeAlert() {
  const { status, start } = useBaseCurrencyChange();
  const [retryError, setRetryError] = useState<string | null>(null);
  const onSettings = useRouterState({ select: (state) => state.location.pathname.replace(/\/$/, '') === '/settings' });
  if (!status || status.state === 'done' || onSettings) return null;
  const { baseCurrencyCode: code, accountsDone, accountsTotal } = status;

  if (status.state === 'failed') {
    const retry = async () => {
      setRetryError(null);
      try {
        await start(code);
      } catch (error) {
        setRetryError(error instanceof Error ? error.message : changeErrorMessage(undefined));
      }
    };
    return (
      <Alert variant="destructive" className="mb-6">
        <AlertTriangle aria-hidden="true" />
        <div className="col-start-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="min-w-0 flex-1 basis-64">
            Converting accounts to {code} stopped at {accountsDone} of {accountsTotal}. Totals may be off until every
            account is converted. <span>{changeErrorMessage(status.error)}</span>
            {retryError && <span className="mt-1 block">{retryError}</span>}
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => void retry()}>
              Try again
            </Button>
            <Button size="sm" variant="outline" asChild>
              <Link to="/settings">Settings</Link>
            </Button>
          </div>
        </div>
      </Alert>
    );
  }

  // A group, not the alert role: the count changes every few seconds and must not be read out each time.
  return (
    <Alert variant="info" role="group" aria-label="Base currency change" className="mb-6">
      <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
      <div className="col-start-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-64">
          <span className="font-medium">
            Converting accounts to {code}: {accountsDone} of {accountsTotal}.
          </span>{' '}
          Totals may be off until every account is converted.
        </p>
        <Button size="sm" variant="outline" asChild>
          <Link to="/settings">Settings</Link>
        </Button>
      </div>
    </Alert>
  );
}
