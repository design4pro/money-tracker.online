import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

export const ORIGIN = 'https://app.example.com';
const API = 'https://api.example.com';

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
  const res = await SELF.fetch(`${API}/api/auth/sign-up/email`, {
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
    SELF.fetch(`${API}${path}`, {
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
