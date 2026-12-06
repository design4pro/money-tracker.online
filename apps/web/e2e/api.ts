import { expect, test, type Browser, type BrowserContext, type Cookie, type Page } from '@playwright/test';

import { PASSWORD, uniqueEmail } from './helpers';

/**
 * Seeds data through `/api` instead of the screens. The screens that create the data are covered by their own
 * tests; a test that only needs the data in place spends its time on the surface it checks. Requests go through the
 * context's request client, so they share the browser's cookies and a session started here is the browser's too.
 */
export type Api = {
  get<T>(url: string): Promise<T>;
  send<T = { id: string }>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, data?: unknown): Promise<T>;
};

/** The app's origin, which Better Auth checks on requests that carry no session yet. */
function origin(): string {
  const baseURL = test.info().project.use.baseURL;
  expect(baseURL, 'baseURL in playwright.config.ts').toBeTruthy();
  return new URL(baseURL as string).origin;
}

export function api(owner: Page | BrowserContext): Api {
  const request = owner.request;
  return {
    async get<T>(url: string) {
      const response = await request.get(url);
      expect(response.ok(), `GET ${url}: ${response.status()}`).toBe(true);
      return (await response.json()) as T;
    },
    async send<T>(method: string, url: string, data?: unknown) {
      const response = await request.fetch(url, { method, data, headers: { origin: origin() } });
      const text = await response.text();
      expect(response.ok(), `${method} ${url}: ${response.status()} ${text.slice(0, 300)}`).toBe(true);
      return (text ? JSON.parse(text) : null) as T;
    },
  };
}

/** Signs up through the API, with no page load; the session cookie lands in the context. Returns the email. */
export async function signUpByApi(owner: Page | BrowserContext, email = uniqueEmail()): Promise<string> {
  await api(owner).send('POST', '/api/auth/sign-up/email', { name: 'E2E User', email, password: PASSWORD });
  return email;
}

/**
 * Signs up a user in a throwaway context and returns its cookies, for a `beforeAll` that seeds data once per worker
 * which the tests then only read. `seed` gets the API client of the signed-in context.
 */
export async function sharedUser(
  browser: Browser,
  seed: (client: Api, email: string) => Promise<void> = async () => {},
): Promise<{ cookies: Cookie[]; email: string }> {
  // The runner gives contexts made here the config's options, `baseURL` included.
  const context = await browser.newContext();
  try {
    const email = await signUpByApi(context);
    await seed(api(context), email);
    return { cookies: await context.cookies(), email };
  } finally {
    await context.close();
  }
}

/** The ids of the user's categories by name, e.g. the starter "Food & drinks". */
export async function categoryIds(client: Api): Promise<Record<string, string>> {
  const categories = await client.get<{ id: string; name: string }[]>('/api/categories');
  return Object.fromEntries(categories.map((category) => [category.name, category.id]));
}

/** Saves the base currency and waits until the background revalue has ended. */
export async function setBaseCurrency(client: Api, code = 'USD'): Promise<void> {
  await client.send('PUT', '/api/settings', { baseCurrencyCode: code });
  for (let attempt = 0; attempt < 60; attempt++) {
    const { baseCurrencyChange } = await client.get<{ baseCurrencyChange: { state: string } | null }>('/api/settings');
    if (baseCurrencyChange?.state !== 'running') return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`The base currency change to ${code} did not finish`);
}

/** Adds a USD account of the "general" type unless `extra` says otherwise, and returns its id. */
export async function createAccount(
  client: Api,
  name: string,
  initialBalance: string,
  extra: { category?: string; currencyCode?: string } = {},
): Promise<string> {
  return (await client.send('POST', '/api/accounts', { name, initialBalance, currencyCode: 'USD', ...extra })).id;
}

/** A day (`YYYY-MM-DD`, today when left out) at noon UTC, as the API's transaction time. */
export function at(day = new Date().toISOString().slice(0, 10)): string {
  return `${day}T12:00:00.000Z`;
}

/** Adds an expense unless `type` says otherwise, and returns its id. */
export async function createTransaction(
  client: Api,
  tx: {
    accountId: string;
    amount: string;
    type?: 'expense' | 'income';
    note?: string;
    categoryId?: string;
    day?: string;
  },
): Promise<string> {
  const { day, type = 'expense', ...rest } = tx;
  return (await client.send('POST', '/api/transactions', { ...rest, type, time: at(day) })).id;
}

/**
 * Signs up with a base currency (USD unless `currency` says otherwise) and a budget line "Food" with `amount` (5 unless
 * given) assigned this month.
 */
export async function seedAssignedFood(
  owner: Page | BrowserContext,
  { amount = '5', currency = 'USD' }: { amount?: string; currency?: string } = {},
): Promise<void> {
  await signUpByApi(owner);
  const client = api(owner);
  await setBaseCurrency(client, currency);
  const { id } = await client.send('POST', '/api/budget/lines', { name: 'Food', categoryIds: [] });
  const { month } = await client.get<{ month: string }>('/api/budget');
  await client.send('PUT', `/api/budget/lines/${id}/assignments/${month}`, { amount });
}

/**
 * Fills the signed-in user's empty ledger with the sample data: 4 accounts, 36 months of transactions, a budget,
 * goals and recurring payments, so every dashboard widget shows something. Goes through `/api/dev/sample-data`, which
 * needs `ENABLE_DEV_SEED=true` in `apps/api/.dev.vars` (the example file has it) and answers 404 off localhost.
 */
export async function seedSampleData(owner: Page | BrowserContext, seed = 1): Promise<void> {
  await api(owner).send('POST', '/api/dev/sample-data', { seed });
}
