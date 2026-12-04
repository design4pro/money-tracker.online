#!/usr/bin/env node
// Signs up a throwaway user on a running money-tracker dev server and fills the account with realistic data through
// `/api`, with no browser. Prints the email, the password and a Playwright storage-state file (the session cookie).
//
// Usage: node .claude/skills/review-env/seed.mts <app-url> [--out <dir>] [--extreme]
//   <app-url>   e.g. http://localhost:5190; its origin must be in TRUSTED_ORIGINS of apps/api/.dev.vars.
//   --out       where seed.json and storage-state.json go (default: ./.design-review/seed).
//   --extreme   adds an 83-character email, long and unbroken names, 11-digit and negative amounts.
//
// Amounts are written as decimal strings built from whole cents, never from float arithmetic.
// Local D1 has no exchange rates, so every amount in a non-base currency is sent with its base-currency `ref` value.
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, extreme: { type: 'boolean', default: false } },
});
if (positionals.length !== 1) {
  console.error('Usage: node .claude/skills/review-env/seed.mts <app-url> [--out <dir>] [--extreme]');
  process.exit(1);
}
const app = new URL(positionals[0]!);
const outDir = resolve(opts.out ?? join('.design-review', 'seed'));
const extreme = opts.extreme ?? false;

// ---- HTTP with a cookie jar -------------------------------------------------------------------------------------

interface Cookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'Strict' | 'Lax' | 'None';
}
const jar = new Map<string, Cookie>();

function keepCookie(header: string): void {
  const [pair = '', ...attributes] = header.split(';').map((part) => part.trim());
  const eq = pair.indexOf('=');
  const cookie: Cookie = {
    name: pair.slice(0, eq),
    value: pair.slice(eq + 1),
    domain: app.hostname,
    path: '/',
    expires: -1,
    httpOnly: false,
    secure: false,
    sameSite: 'Lax',
  };
  for (const attribute of attributes) {
    const [key = '', value = ''] = attribute.split('=');
    const name = key.toLowerCase();
    if (name === 'path') cookie.path = value;
    else if (name === 'max-age') cookie.expires = Math.floor(Date.now() / 1000) + Number(value);
    else if (name === 'expires' && cookie.expires === -1) cookie.expires = Math.floor(Date.parse(value) / 1000);
    else if (name === 'httponly') cookie.httpOnly = true;
    else if (name === 'secure') cookie.secure = true;
    else if (name === 'samesite') {
      cookie.sameSite = (value.charAt(0).toUpperCase() + value.slice(1).toLowerCase()) as Cookie['sameSite'];
    }
  }
  if (cookie.expires !== -1 && cookie.expires * 1000 <= Date.now()) jar.delete(cookie.name);
  else jar.set(cookie.name, cookie);
}

async function call<T = { id: string }>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { origin: app.origin };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (jar.size) headers.cookie = [...jar.values()].map((c) => `${c.name}=${c.value}`).join('; ');
  const response = await fetch(new URL(path, app), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  // Node's fetch has `getSetCookie` (one entry per cookie), but the repo's @types/node does not declare it.
  const setCookies = (response.headers as Headers & { getSetCookie(): string[] }).getSetCookie();
  for (const header of setCookies) keepCookie(header);
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : null) as T;
}

// ---- Values -----------------------------------------------------------------------------------------------------

/** A decimal string from whole cents, e.g. 123456 -> "1234.56". */
function money(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

const now = new Date();
const today = now.toISOString().slice(0, 10);
/** `YYYY-MM` for `offset` months from now (negative is the past). */
function monthOf(offset: number): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  return d.toISOString().slice(0, 7);
}
/** `YYYY-MM-DD` in the month `offset` months from now; never later than today in the current month. */
function dayOf(offset: number, day: number): string {
  const date = `${monthOf(offset)}-${String(Math.min(day, 28)).padStart(2, '0')}`;
  return offset === 0 && date > today ? today : date;
}
const at = (day: string) => `${day}T09:00:00.000Z`;

const stamp = `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
function extremeEmail(): string {
  const domain = '@household-finances.example';
  const local = `anastazja.konstantynopolitanczykowna-wisniewska.${stamp}`;
  return (local + 'x'.repeat(83)).slice(0, 83 - domain.length) + domain;
}
const email = extreme ? extremeEmail() : `review-${stamp}@example.com`;
const password = randomBytes(12).toString('base64url');
const name = extreme ? 'Anastazja Konstantynopolitańczykówna-Wiśniewska' : 'Ana Review';

// ---- Seed -------------------------------------------------------------------------------------------------------

await call('POST', '/api/auth/sign-up/email', { name, email, password });
if (!jar.size) {
  throw new Error(
    'Sign-up returned no session cookie; email verification is probably on (RESEND_API_KEY in .dev.vars).',
  );
}

await call('PUT', '/api/settings', { baseCurrencyCode: 'PLN' });
await call('PUT', '/api/settings/currencies', { codes: ['PLN', 'EUR', 'USD'] });

const categories = await call<{ id: string; name: string }[]>('GET', '/api/categories');
const cat: Record<string, string> = Object.fromEntries(categories.map((c) => [c.name, c.id]));
cat.Utilities = (
  await call('POST', '/api/categories', { name: 'Utilities', color: '#0891b2', parentId: cat.Housing })
).id;
const kids = extreme ? 'Kids and school activities including after-school clubs, trips and summer camps' : 'Kids';
cat[kids] = (await call('POST', '/api/categories', { name: kids, color: '#14b8a6' })).id;

/** Rates the seeded refs use: 1 EUR = 4.30 PLN, 1 USD = 4.00 PLN (in hundredths of a złoty). */
const RATE: Record<string, number> = { PLN: 100, EUR: 430, USD: 400 };
const ref = (currency: string, cents: number) => money(Math.round((cents * RATE[currency]!) / 100));

const acc: Record<string, { id: string; currency: string }> = {};
async function account(key: string, accountName: string, category: string, currency: string, cents: number) {
  const body: Record<string, unknown> = {
    name: accountName,
    category,
    currencyCode: currency,
    initialBalance: money(cents),
  };
  if (currency !== 'PLN') body.refInitialBalance = ref(currency, cents);
  if (category === 'credit-card') body.creditLimit = '10000.00';
  acc[key] = { id: (await call('POST', '/api/accounts', body)).id, currency };
}
await account('main', 'Main current account', 'current-account', 'PLN', 1284055);
await account('everyday', 'Everyday', 'general', 'PLN', 152040);
await account('wallet', 'Wallet', 'cash', 'PLN', 23000);
await account('card', 'Credit card', 'credit-card', 'PLN', -154020);
await account('emergency', 'Emergency fund', 'saving', 'PLN', 4800000);
await account('holiday', 'Holiday savings', 'saving', 'EUR', 95000);
await account('gift', 'Gift cards', 'bonus', 'PLN', 15000);
await account('insurance', 'Life insurance', 'insurance', 'PLN', 0);
await account('broker', 'Brokerage', 'investment', 'USD', 2540000);
await account('mortgage', 'Mortgage', 'loan', 'PLN', -41235075);
await account('overdraft', 'Overdraft line', 'overdraft', 'PLN', 0);
await account('crypto', 'Cold wallet', 'crypto', 'PLN', 312000);
await account('car', 'Car', 'vehicle', 'PLN', 3800000);
if (extreme) {
  await account(
    'joint',
    'Joint household account with Marek for bills, repairs, school trips and holidays 2027-2028',
    'current-account',
    'PLN',
    321000,
  );
  await account('unbroken', 'Konstantynopolitańczykowianeczkaoszczędnościowamaksymalna', 'saving', 'PLN', 77777);
  await account('huge', 'Family investment portfolio', 'investment', 'PLN', 1234567890123);
  await account('hugeLoan', 'House mortgage', 'loan', 'PLN', -9876543210987);
}

let transactions = 0;
/** The id and day of every transaction, so the newest can get payees and tags at the end. */
const created: { id: string; day: string }[] = [];
async function tx(
  key: string,
  type: 'income' | 'expense',
  cents: number,
  day: string,
  category?: string,
  note?: string,
) {
  const { id: accountId, currency } = acc[key]!;
  const { id } = await call('POST', '/api/transactions', {
    accountId,
    type,
    amount: money(cents),
    refAmount: currency === 'PLN' ? undefined : ref(currency, cents),
    time: at(day),
    categoryId: category ? cat[category] : null,
    note: note ?? null,
  });
  created.push({ id, day });
  transactions++;
}

// Six months, oldest first; the current month only up to today.
for (let i = 0; i < 6; i++) {
  const offset = i - 5;
  const day = (d: number) => dayOf(offset, d);
  const inPast = (d: number) => offset < 0 || d <= now.getUTCDate();
  await tx('main', 'income', 945000 + i * 3500, day(1), 'Income', 'Salary ACME Sp. z o.o.');
  if (inPast(2)) await tx('main', 'expense', 320000, day(2), 'Housing', 'Rent');
  if (inPast(5)) await tx('card', 'expense', 61233 + i * 307, day(5), 'Groceries', 'Biedronka');
  if (inPast(9)) await tx('card', 'expense', 9540 + i * 100, day(9), 'Restaurants');
  if (inPast(12)) await tx('main', 'expense', 41218 + i * 1310, day(12), 'Utilities', 'Electricity and gas');
  if (inPast(14)) await tx('wallet', 'expense', 1850, day(14), 'Transport', 'Bus ticket');
  if (inPast(18)) await tx('card', 'expense', 26890 + i * 475, day(18), 'Groceries', 'Lidl');
  if (inPast(20)) await tx('card', 'expense', 5999, day(20), 'Entertainment', 'Streaming');
  if (inPast(22) && i % 2 === 0) await tx('everyday', 'expense', 12000, day(22), 'Health', 'Pharmacy');
  if (inPast(25)) await tx('broker', 'income', 15244 + i * 1000, day(25), 'Income', 'Dividends');
  if (inPast(26) && i % 3 === 1) await tx('holiday', 'expense', 5420, day(26), 'Restaurants', 'Dinner in Lisbon');
}
// Over the Transport budget this month.
await tx('main', 'expense', 41250, dayOf(0, 1), 'Transport', 'Fuel');
await tx('main', 'expense', 78000, dayOf(-1, 3), kids, 'Swimming club');
if (extreme) {
  await tx('huge', 'income', 1234567890123, dayOf(-1, 15), 'Income', 'Inheritance');
  await tx(
    'huge',
    'expense',
    9876543210987,
    dayOf(-1, 16),
    'Shopping',
    'A very long note that keeps going so it has to wrap or be cut off somewhere in every list and dialog it shows up in, ' +
      'Konstantynopolitańczykowianeczkaoszczędnościowamaksymalnabezspacji',
  );
}

const transfer = (from: string, to: string, fromCents: number, toCents: number, day: string, note: string) =>
  call('POST', '/api/transfers', {
    fromAccountId: acc[from]!.id,
    toAccountId: acc[to]!.id,
    fromAmount: money(fromCents),
    toAmount: money(toCents),
    refAmount: money(fromCents),
    time: at(day),
    note,
  });
await transfer('main', 'emergency', 200000, 200000, dayOf(-1, 28), 'Monthly saving');
await transfer('main', 'holiday', 43000, 10000, dayOf(-2, 27), 'Holiday money');

const budgetMonths = [monthOf(-2), monthOf(-1), monthOf(0)];
async function budgetLine(lineName: string, names: string[], cents: number) {
  const { id } = await call('POST', '/api/budget/lines', { name: lineName, categoryIds: names.map((n) => cat[n]) });
  for (const month of budgetMonths) {
    await call('PUT', `/api/budget/lines/${id}/assignments/${month}`, { amount: money(cents) });
  }
}
await budgetLine('Food', ['Food & drinks', 'Groceries', 'Restaurants'], 140000);
await budgetLine('Housing', ['Housing', 'Utilities'], 410000);
await budgetLine('Transport', ['Transport'], 30000);
await budgetLine('Fun', ['Entertainment'], 15000);
await budgetLine(extreme ? kids : 'Kids', [kids], 80000);

async function goal(goalName: string, cents: number, targetDate: string | null, accounts: object[]) {
  const { id } = await call('POST', '/api/goals', {
    name: goalName,
    currencyCode: 'PLN',
    targetAmount: money(cents),
    targetDate,
  });
  if (accounts.length) await call('PUT', `/api/goals/${id}/accounts`, { accounts });
}
const share = (key: string, sharePercent: string) => ({ accountId: acc[key]!.id, sharePercent });
const fixed = (key: string, cents: number) => ({ accountId: acc[key]!.id, fixedAmount: money(cents) });
await goal('Emergency fund', 6000000, dayOf(7, 30), [share('emergency', '50')]);
await goal('New laptop', 500000, dayOf(3, 15), [fixed('main', 500000)]);
await goal('Wedding gift for Ola', 100000, null, [fixed('main', 100000)]);
await goal('Winter tyres', 240000, dayOf(-2, 10), [share('everyday', '25')]);
await goal(
  extreme
    ? 'Family holiday in Portugal with the grandparents, the cousins and the dog, next summer or the one after'.slice(
        0,
        100,
      )
    : 'Family holiday in Portugal',
  650000,
  dayOf(9, 1),
  [],
);

const recurring = (body: Record<string, unknown>) => call('POST', '/api/recurring', { interval: 1, ...body });
await recurring({
  name: 'Rent',
  accountId: acc.main!.id,
  categoryId: cat.Housing,
  type: 'expense',
  amount: '3200.00',
  unit: 'month',
  startDate: dayOf(-5, 2),
});
await recurring({
  name: 'Salary',
  accountId: acc.main!.id,
  categoryId: cat.Income,
  type: 'income',
  amount: '9450.00',
  unit: 'month',
  startDate: dayOf(-5, 1),
});
await recurring({
  name: 'Streaming',
  accountId: acc.card!.id,
  categoryId: cat.Entertainment,
  type: 'expense',
  amount: '59.99',
  unit: 'month',
  startDate: dayOf(-5, 20),
});
await recurring({
  name: 'Car insurance',
  accountId: acc.main!.id,
  type: 'expense',
  amount: '1890.00',
  unit: 'year',
  startDate: dayOf(-1, 15),
});
await recurring({
  name: extreme
    ? 'Swimming club for both children every second week, including the summer camp deposit'
    : 'Swimming club',
  accountId: acc.card!.id,
  categoryId: cat[kids],
  type: 'expense',
  amount: '45.00',
  unit: 'week',
  interval: 2,
  startDate: dayOf(-3, 1),
});

const tagNames = ['household', 'work', 'reimbursable'];
if (extreme) tagNames.push('reimbursable-for-the-company-trip-to-lisbon', 'kids');
const tag: Record<string, string> = {};
for (const tagName of tagNames) tag[tagName] = (await call('POST', '/api/tags', { name: tagName })).id;
const payeeNames = ['Biedronka', 'Lidl', 'Orlen'];
if (extreme) payeeNames.push('Swimming club Delfin Warszawa - Ursynow branch, pool entrance from the car park');
const payee: Record<string, string> = {};
for (const payeeName of payeeNames) payee[payeeName] = (await call('POST', '/api/payees', { name: payeeName })).id;

// Payees and tags on the newest transactions, so Latest transactions shows a short and a long payee with one to all
// tags; --extreme uses its long payee and long tag names.
const newest = [...created].sort((a, b) => b.day.localeCompare(a.day)).slice(0, 4);
const labels: { payee?: string; tags: string[] }[] = [
  { tags: ['household'] },
  { payee: 'Lidl', tags: ['household', 'work'] },
  { payee: extreme ? payeeNames.at(-1)! : 'Orlen', tags: tagNames },
  { tags: extreme ? ['reimbursable-for-the-company-trip-to-lisbon', 'kids'] : ['reimbursable', 'work'] },
];
for (const [i, { id }] of newest.entries()) {
  const { payee: payeeName, tags } = labels[i]!;
  if (payeeName) await call('PUT', `/api/transactions/${id}/payee`, { payeeId: payee[payeeName] });
  await call('PUT', `/api/transactions/${id}/tags`, { tagIds: tags.map((name) => tag[name]) });
}

// ---- Output -----------------------------------------------------------------------------------------------------

mkdirSync(outDir, { recursive: true });
const storageState = join(outDir, 'storage-state.json');
writeFileSync(storageState, JSON.stringify({ cookies: [...jar.values()], origins: [] }, null, 2));
const result = {
  url: app.origin,
  email,
  password,
  storageState,
  accounts: Object.keys(acc).length,
  transactions,
  extreme,
};
writeFileSync(join(outDir, 'seed.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
