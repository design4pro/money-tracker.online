import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** The width of the widget's normal size; in a narrower container its checkbox and text overlap. */
const NORMAL_WIDTH = 300;
/**
 * How long a run of the check (loading the script included) may go without an answer before it counts as failed. The
 * wait stops while Cloudflare asks the visitor to do something, who may take as long as they need. A script that
 * arrives later is still used: the next run waits on the same load.
 */
const ANSWER_LIMIT_MS = 30_000;

/** The parts of Cloudflare's `window.turnstile` this app uses. */
interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      appearance: 'interaction-only';
      size: 'normal' | 'compact';
      language: string;
      callback: (token: string) => void;
      'error-callback': () => boolean;
      'expired-callback': () => void;
      'before-interactive-callback': () => void;
      'after-interactive-callback': () => void;
    },
  ): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

/** Loads Cloudflare's script once for the page; a load that fails is forgotten, so the next call tries again. */
function loadTurnstile(): Promise<TurnstileApi> {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      script.remove();
      loading = null;
      reject(new Error('the Turnstile script did not load'));
    };
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail());
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}

export interface TurnstileHandle {
  /** Runs the check again for a new single-use token, loading the script first if it never arrived. */
  reset(): void;
}

/**
 * Cloudflare Turnstile, visible only when it asks the visitor to do something. `onToken` gets each token the widget
 * produces; `onError` hears that the widget failed, could not be drawn, its script did not load, or a run (from the
 * first render or `reset()`) had no answer within ANSWER_LIMIT_MS.
 */
export function Turnstile({
  siteKey,
  onToken,
  onError,
  ref,
}: {
  siteKey: string;
  onToken: (token: string) => void;
  onError: () => void;
  ref?: Ref<TurnstileHandle>;
}) {
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [load, setLoad] = useState(0);
  // The widget keeps the callbacks it was rendered with, so they go through a ref to reach the current ones.
  const handlers = useRef({ onToken, onError });
  useEffect(() => {
    handlers.current = { onToken, onError };
  });

  // The wait for the current run's answer: `awaiting` until a token or an error, with a timer while nobody interacts.
  const deadline = useRef<{ awaiting: boolean; timer?: ReturnType<typeof setTimeout> }>({ awaiting: false });

  /** Starts the wait for a run's answer; when it runs out, the run has failed. */
  function awaitAnswer() {
    const wait = deadline.current;
    clearTimeout(wait.timer);
    wait.awaiting = true;
    wait.timer = setTimeout(() => {
      wait.awaiting = false;
      handlers.current.onError();
    }, ANSWER_LIMIT_MS);
  }

  function answered() {
    clearTimeout(deadline.current.timer);
    deadline.current.awaiting = false;
  }

  useEffect(() => {
    let removed = false;
    awaitAnswer();
    void loadTurnstile().then(
      (turnstile) => {
        if (removed) return;
        try {
          widget.current = turnstile.render(container.current!, {
            sitekey: siteKey,
            appearance: 'interaction-only',
            size: container.current!.clientWidth < NORMAL_WIDTH ? 'compact' : 'normal',
            language: 'en',
            callback: (token) => {
              answered();
              handlers.current.onToken(token);
            },
            'error-callback': () => {
              answered();
              handlers.current.onError();
              return true;
            },
            // A token is sent as soon as it arrives, so its expiry changes nothing.
            'expired-callback': () => {},
            'before-interactive-callback': () => clearTimeout(deadline.current.timer),
            'after-interactive-callback': () => {
              if (deadline.current.awaiting) awaitAnswer();
            },
          });
        } catch {
          answered();
          handlers.current.onError();
        }
      },
      () => {
        if (removed) return;
        answered();
        handlers.current.onError();
      },
    );
    return () => {
      removed = true;
      answered();
      if (widget.current !== null) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey, load]);

  useImperativeHandle(
    ref,
    () => ({
      reset() {
        if (widget.current === null) {
          setLoad((n) => n + 1);
        } else {
          awaitAnswer();
          window.turnstile?.reset(widget.current);
        }
      },
    }),
    [],
  );

  return <div ref={container} />;
}
