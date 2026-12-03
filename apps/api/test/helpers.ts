import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

import worker from '../src/index';

export const ORIGIN = 'https://app.example.com';
const API = 'https://api.example.com';

/**
 * Sends a request to the Worker's own `fetch` handler, with the test bindings, and waits for its `waitUntil` work.
 * `SELF.fetch` reaches the same handler, but in @cloudflare/vitest-pool-workers 0.23 every call costs more than the
 * one before it within a test file (500 calls to /health: 0.04 s for the first hundred, 0.8 s for the fifth), so a
 * file with a hundred tests spent most of its time there. The few unauthenticated checks still go through `SELF`.
 * Because `waitOnExecutionContext` holds each request until its `waitUntil` work is done, these tests do not catch
 * races with work that runs after the response.
 */
export async function fetchWorker(url: string, init?: RequestInit): Promise<Response> {
  const ctx = createExecutionContext();
  const response = await worker.fetch(new Request(url, init), env as never, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

export async function resetDatabase() {
  await env.DB.batch(
    [
      'exchange_rates',
      'user_currencies',
      'import_batch_transactions',
      'import_batches',
      'recurring_payments',
      'goal_accounts',
      'goals',
      'budget_assignments',
      'budget_line_categories',
      'budget_lines',
      'payee_aliases',
      'transaction_tags',
      'tags',
      'balances',
      'transaction_splits',
      'transactions',
      'payees',
      'accounts',
      'categories',
      'user_settings',
      'session',
      'account',
      'verification',
      'user',
    ].map((table) => env.DB.prepare(`DELETE FROM ${table}`)),
  );
}

export interface Client {
  userId: string;
  request: (path: string, init?: { method?: string; body?: unknown }) => Promise<Response>;
  json: <T = any>(path: string, init?: { method?: string; body?: unknown }) => Promise<{ status: number; body: T }>;
}

/** Signs a new user up through the real auth routes and returns a client that sends the session cookie. */
export async function signUp(email: string): Promise<Client> {
  const res = await fetchWorker(`${API}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ email, password: 'correct horse battery', name: email.split('@')[0] }),
  });
  if (res.status !== 200) throw new Error(`sign-up failed: ${res.status} ${await res.text()}`);
  const cookie = res.headers
    .getSetCookie()
    .map((c: string) => c.split(';')[0])
    .join('; ');
  const { user } = await res.json<{ user: { id: string } }>();

  const request: Client['request'] = (path, init = {}) =>
    fetchWorker(`${API}${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: { cookie, origin: ORIGIN, ...(init.body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  const json: Client['json'] = async (path, init) => {
    const response = await request(path, init);
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  return { userId: user.id, request, json };
}
