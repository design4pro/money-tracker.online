import {
  createExecutionContext,
  runDurableObjectAlarm,
  runInDurableObject,
  waitOnExecutionContext,
} from 'cloudflare:test';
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
      'recurring_candidate_resolutions',
      'recurring_payments',
      'goal_accounts',
      'goals',
      'budget_assignments',
      'budget_line_categories',
      'budget_line_notes',
      'budget_month_notes',
      'budget_lines',
      'budget_line_groups',
      'payee_aliases',
      'payee_ignored_names',
      'transaction_automations',
      'transaction_template_tags',
      'transaction_templates',
      'tracker_transactions',
      'tracker_categories',
      'trackers',
      'transaction_group_items',
      'transaction_groups',
      'transaction_tags',
      'category_tags',
      'transfer_suggestion_dismissals',
      'refund_links',
      'tags',
      'balances',
      'transaction_splits',
      'transactions',
      'payees',
      'accounts',
      'categories',
      'demo_start_count',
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
  /** The session cookie header, for requests that need other bindings than `fetchWorker` passes. */
  cookie: string;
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
  return { userId: user.id, cookie, request, json };
}

/**
 * Runs the object's alarm until its change is no longer running, whether it is done, failed or gone. A test-run alarm
 * also fires on its own, so a step may already be under way when this looks; it waits for those too.
 */
export async function finishChange(name: string, limit = 400): Promise<void> {
  const stub = env.LEDGER.getByName(name);
  for (let run = 0; run < limit; run++) {
    const ran = await runDurableObjectAlarm(stub);
    const status = await stub.baseCurrencyChange();
    if (status?.state !== 'running') return;
    if (!ran) await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`the change of ${name} is still running`);
}

/** Deletes the object's storage and alarm, so a test starts with no change record. */
export async function resetLedger(...names: string[]) {
  for (const name of names) {
    await runInDurableObject(env.LEDGER.getByName(name), async (_instance, state) => {
      await state.storage.deleteAlarm();
      await state.storage.deleteAll();
    });
  }
}

/**
 * A D1 binding that counts every call that reaches the database: `all`, `first`, `run`, `raw`, `exec` and `batch`.
 * `queries` counts statements, so a batch adds one for each of its own.
 *
 * With `meterRows`, `rowsRead` sums `meta.rows_read` of every statement. `raw` and `first` return no metadata, so a
 * metered one runs a second time through `all` to learn it: use it for reads only, and not while timing.
 */
export function countingD1(real: D1Database, { meterRows = false } = {}) {
  const counter = { calls: 0, queries: 0, rowsRead: 0 };
  const originals = new WeakMap<object, D1PreparedStatement>();
  const count = (queries: number) => {
    counter.calls++;
    counter.queries += queries;
  };
  const meter = (...results: unknown[]) => {
    if (!meterRows) return;
    for (const result of results) counter.rowsRead += (result as D1Result).meta.rows_read;
  };
  const wrap = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => {
    const proxy: D1PreparedStatement = new Proxy(statement, {
      get(target, prop) {
        if (prop === 'all' || prop === 'run') {
          return async () => {
            count(1);
            const result = await target[prop]();
            meter(result);
            return result;
          };
        }
        if (prop === 'first' || prop === 'raw') {
          return async (...args: unknown[]) => {
            if (meterRows && !/^\s*(select|with)\b/i.test(sql)) throw new Error(`cannot meter ${prop}() of: ${sql}`);
            count(1);
            const result = await (target as any)[prop](...args);
            if (meterRows) meter(await target.all());
            return result;
          };
        }
        if (prop === 'bind') return (...args: unknown[]) => wrap(target.bind(...args), sql);
        const value = (target as any)[prop];
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    originals.set(proxy, statement);
    return proxy;
  };
  const d1 = new Proxy(real, {
    get(target, prop) {
      if (prop === 'prepare') return (sql: string) => wrap(target.prepare(sql), sql);
      if (prop === 'batch') {
        return async (statements: D1PreparedStatement[]) => {
          count(statements.length);
          const results = await target.batch(statements.map((s) => originals.get(s) ?? s));
          meter(...results);
          return results;
        };
      }
      if (prop === 'exec') {
        return (sql: string) => {
          if (meterRows) throw new Error(`cannot meter exec() of: ${sql}`);
          count(1);
          return target.exec(sql);
        };
      }
      const value = (target as any)[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { d1, counter };
}
