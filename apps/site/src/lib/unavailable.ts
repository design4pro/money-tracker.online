/** The status and caching of the error page (`Unavailable.astro`): not cached, so the next visit tries again. */
export function markUnavailable(response: { status?: number; headers: Headers }) {
  response.status = 503;
  response.headers.set('Cache-Control', 'no-store');
}
