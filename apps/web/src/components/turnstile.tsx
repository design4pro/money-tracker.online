import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** The width of the widget's normal size; in a narrower container its checkbox and text overlap. */
const NORMAL_WIDTH = 300;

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
 * produces; `onError` hears that the widget failed, could not be drawn, or its script did not load.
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

  useEffect(() => {
    let removed = false;
    void loadTurnstile().then(
      (turnstile) => {
        if (removed) return;
        try {
          widget.current = turnstile.render(container.current!, {
            sitekey: siteKey,
            appearance: 'interaction-only',
            size: container.current!.clientWidth < NORMAL_WIDTH ? 'compact' : 'normal',
            language: 'en',
            callback: (token) => handlers.current.onToken(token),
            'error-callback': () => {
              handlers.current.onError();
              return true;
            },
            // A token is sent as soon as it arrives, so its expiry changes nothing.
            'expired-callback': () => {},
          });
        } catch {
          handlers.current.onError();
        }
      },
      () => {
        if (!removed) handlers.current.onError();
      },
    );
    return () => {
      removed = true;
      if (widget.current !== null) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey, load]);

  useImperativeHandle(
    ref,
    () => ({
      reset() {
        if (widget.current === null) setLoad((n) => n + 1);
        else window.turnstile?.reset(widget.current);
      },
    }),
    [],
  );

  return <div ref={container} />;
}
