// The local copy of the site: its D1, R2 and KV state, and the starting content in it. `astro dev` only.
import { rmSync } from 'node:fs';

/** Removes the local database, so the next start gets the current starting content. Run while no server uses it. */
export function wipeLocalState() {
  rmSync(new URL('../.wrangler/state', import.meta.url), { recursive: true, force: true });
}

/**
 * Applies the seed with its content and completes EmDash's setup, through its development-only endpoint.
 * @param {string} origin The running dev server, such as `http://localhost:4321`.
 * @returns {Promise<string>} An API token of the local admin.
 */
export async function seedLocalSite(origin) {
  const response = await fetch(new URL('/_emdash/api/setup/dev-bypass?token=1', origin));
  const body = await response.text();
  if (!response.ok) throw new Error(`Seeding the local site failed (${response.status}): ${body}`);
  const token = JSON.parse(body).data?.token;
  if (!token) throw new Error('Seeding the local site returned no API token');
  return token;
}
