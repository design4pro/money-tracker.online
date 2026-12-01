import { createFileRoute } from '@tanstack/react-router';
import { env } from 'cloudflare:workers';

/**
 * Forwards every `/api/*` request of the browser to the API Worker through the service binding, so the browser
 * only ever talks to one origin and the session cookie stays first-party (no CORS, no third-party cookies).
 */
function forward({ request }: { request: Request }): Promise<Response> {
  const url = new URL(request.url);
  return env.API.fetch(new Request(`https://api.internal${url.pathname}${url.search}`, request));
}

export const Route = createFileRoute('/api/$')({
  server: {
    handlers: {
      GET: forward,
      POST: forward,
      PUT: forward,
      PATCH: forward,
      DELETE: forward,
      OPTIONS: forward,
    },
  },
});
