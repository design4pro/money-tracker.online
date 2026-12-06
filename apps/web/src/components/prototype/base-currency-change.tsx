/**
 * PROTOTYPE (issue #147, throwaway): the progress UI of an asynchronous base currency change, against a fake backend.
 *
 * The "server" is a record in sessionStorage (so a reload keeps it) that the floating PrototypePanel steps through
 * running 0..12, done with skipped values, and failed. The provider polls it the way the real client would poll
 * `GET /settings`: every 2 s while `state` is `running`, paused while the tab is hidden, stopped on done or failed;
 * on done it calls `router.invalidate()` once.
 *
 * Nothing here calls the API. Delete this file and its three mount points to remove the prototype.
 */
import { Link, useRouter, useRouterState } from '@tanstack/react-router';
import { AlertTriangle, Loader2 } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Alert } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';

export interface BaseCurrencyChange {
  state: 'running' | 'failed' | 'done';
  baseCurrencyCode: string;
  accountsDone: number;
  accountsTotal: number;
  skipped: number;
  error?: string;
}

export const ACCOUNTS_TOTAL = 12;
export const SKIPPED_ON_DONE = 4;
const STORAGE_KEY = 'prototype:baseCurrencyChange';
const POLL_MS = 2000;

// ---- the fake server -------------------------------------------------------------------------------------------

const listeners = new Set<() => void>();

/** `GET /settings`, `baseCurrencyChange` part. */
export function fakeGet(): BaseCurrencyChange | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as BaseCurrencyChange) : null;
  } catch {
    return null;
  }
}

function fakeSet(next: BaseCurrencyChange | null) {
  if (next) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  else sessionStorage.removeItem(STORAGE_KEY);
  listeners.forEach((listener) => listener());
}

/** `PUT /settings` answering 202. Q6: a different currency, or the same one after a failure, restarts from 0. */
export function fakePut(code: string): BaseCurrencyChange {
  const current = fakeGet();
  if (current?.state === 'running' && current.baseCurrencyCode === code) return current;
  const started: BaseCurrencyChange = {
    state: 'running',
    baseCurrencyCode: code,
    accountsDone: 0,
    accountsTotal: ACCOUNTS_TOTAL,
    skipped: 0,
  };
  fakeSet(started);
  return started;
}

export const server = {
  start: (code: string) => fakePut(code),
  step() {
    const current = fakeGet();
    if (current?.state !== 'running') return;
    const accountsDone = current.accountsDone + 1;
    fakeSet(
      accountsDone >= current.accountsTotal
        ? { ...current, accountsDone, state: 'done', skipped: SKIPPED_ON_DONE }
        : { ...current, accountsDone },
    );
  },
  finish() {
    const current = fakeGet();
    if (current) fakeSet({ ...current, accountsDone: current.accountsTotal, state: 'done', skipped: SKIPPED_ON_DONE });
  },
  fail() {
    const current = fakeGet();
    if (current)
      fakeSet({
        ...current,
        state: 'failed',
        accountsDone: current.accountsDone || 7,
        error: 'The exchange rates could not be loaded.',
      });
  },
  reset: () => fakeSet(null),
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

// ---- the client: poll, share, invalidate -----------------------------------------------------------------------

interface ChangeContext {
  /** What this client last read from GET /settings. */
  status: BaseCurrencyChange | null;
  /** Set when the user saved from this tab, so the card says "Saved." only for a change they watched. */
  finished: { skipped: number } | null;
  polls: number;
  start: (code: string) => void;
}

const Ctx = createContext<ChangeContext | null>(null);

export function useBaseCurrencyChange(): ChangeContext {
  const value = useContext(Ctx);
  if (!value) throw new Error('BaseCurrencyChangeProvider is missing');
  return value;
}

export function BaseCurrencyChangeProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<BaseCurrencyChange | null>(null);
  const [finished, setFinished] = useState<{ skipped: number } | null>(null);
  const [polls, setPolls] = useState(0);
  const watching = useRef(false);

  // The first read is the page load's GET /settings.
  useEffect(() => setStatus(fakeGet()), []);

  const read = useCallback(() => {
    setPolls((count) => count + 1);
    setStatus((previous) => {
      const next = fakeGet();
      if (previous?.state === 'running' && next?.state === 'done') {
        // Once, for the change this tab watched: the page data now matches the new base currency.
        void router.invalidate();
        if (watching.current) setFinished({ skipped: next.skipped });
        watching.current = false;
      }
      return next;
    });
  }, [router]);

  const running = status?.state === 'running';
  useEffect(() => {
    if (!running) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const arm = () => {
      if (!timer) timer = setInterval(read, POLL_MS);
    };
    const disarm = () => {
      clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => {
      if (document.hidden) disarm();
      else {
        read();
        arm();
      }
    };
    if (!document.hidden) arm();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disarm();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [running, read]);

  const start = useCallback((code: string) => {
    watching.current = true;
    setFinished(null);
    setStatus(fakePut(code));
  }, []);

  const value = useMemo(() => ({ status, finished, polls, start }), [status, finished, polls, start]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// ---- the app-wide alert ----------------------------------------------------------------------------------------

export function BaseCurrencyChangeAlert() {
  const { status, start } = useBaseCurrencyChange();
  const onSettings = useRouterState({ select: (state) => state.location.pathname.replace(/\/$/, '') === '/settings' });
  if (!status || status.state === 'done') return null;
  // The card on Settings says the same thing in more room, so the alert would only repeat it there.
  if (onSettings) return null;
  const { baseCurrencyCode: code, accountsDone, accountsTotal } = status;
  if (status.state === 'failed') {
    return (
      <Alert variant="destructive" className="mb-6">
        <AlertTriangle aria-hidden="true" />
        <div className="col-start-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="min-w-0 flex-1 basis-64">
            Converting accounts to {code} stopped at {accountsDone} of {accountsTotal}. Totals may be off until every
            account is converted.
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => start(code)}>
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
  return (
    <Alert variant="info" className="mb-6">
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

// ---- the floating panel ----------------------------------------------------------------------------------------

export function PrototypePanel() {
  const { status, polls } = useBaseCurrencyChange();
  const [auto, setAuto] = useState(false);
  const [open, setOpen] = useState(true);
  const serverState = useServerState();
  useEffect(() => {
    if (!auto) return;
    const timer = setInterval(server.step, 1200);
    return () => clearInterval(timer);
  }, [auto]);
  if (!import.meta.env.DEV) return null;
  return (
    <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 md:bottom-4">
      <div className="rounded-xl bg-foreground p-2 text-xs text-background shadow-lg">
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <button
            type="button"
            className="rounded px-2 py-1 font-semibold underline-offset-2 hover:underline"
            onClick={() => setOpen(!open)}
          >
            PROTOTYPE #147 {open ? '-' : '+'}
          </button>
          {open && (
            <>
              <PanelButton onClick={() => server.start('EUR')}>Start (EUR)</PanelButton>
              <PanelButton onClick={server.step}>Step +1</PanelButton>
              <PanelButton onClick={() => setAuto(!auto)}>Auto: {auto ? 'on' : 'off'}</PanelButton>
              <PanelButton onClick={server.finish}>Done (skipped {SKIPPED_ON_DONE})</PanelButton>
              <PanelButton onClick={server.fail}>Fail</PanelButton>
              <PanelButton onClick={server.reset}>Reset</PanelButton>
            </>
          )}
        </div>
        {open && (
          <p className="mt-1.5 text-center font-mono text-[11px] opacity-80">
            server: {serverState ? `${serverState.state} ${serverState.accountsDone}/${serverState.accountsTotal}` : 'null'}
            {' | '}
            client sees: {status ? `${status.state} ${status.accountsDone}/${status.accountsTotal}` : 'null'}
            {' | '}polls: {polls}
          </p>
        )}
      </div>
    </div>
  );
}

function PanelButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button size="sm" variant="secondary" className="h-7 px-2 text-xs" onClick={onClick}>
      {children}
    </Button>
  );
}

function useServerState(): BaseCurrencyChange | null {
  const [value, setValue] = useState<BaseCurrencyChange | null>(null);
  useEffect(() => {
    setValue(fakeGet());
    return server.subscribe(() => setValue(fakeGet()));
  }, []);
  return value;
}
