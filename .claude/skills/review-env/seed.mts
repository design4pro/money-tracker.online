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
/** The day `days` after `day` (negative is before). */
function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
/** How many times `at` gave each day, so transactions of one day get distinct times in the order they are made. */
const perDay = new Map<string, number>();
/** A time on `day`: 09:00 for its first transaction, 09:01 for the next, and so on. */
function at(day: string): string {
  const index = perDay.get(day) ?? 0;
  perDay.set(day, index + 1);
  return `${day}T09:${String(index).padStart(2, '0')}:00.000Z`;
}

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
async function account(
  key: string,
  accountName: string,
  category: string,
  currency: string,
  cents: number,
  more: { limitCents?: number; excludeFromStats?: boolean } = {},
) {
  const body: Record<string, unknown> = {
    name: accountName,
    category,
    currencyCode: currency,
    initialBalance: money(cents),
  };
  if (currency !== 'PLN') body.refInitialBalance = ref(currency, cents);
  if (more.limitCents !== undefined) {
    body.creditLimit = money(more.limitCents);
    if (currency !== 'PLN') body.refCreditLimit = ref(currency, more.limitCents);
  }
  if (more.excludeFromStats) body.excludeFromStats = true;
  acc[key] = { id: (await call('POST', '/api/accounts', body)).id, currency };
}
await account('main', 'Main current account', 'current-account', 'PLN', 1284055);
await account('everyday', 'Everyday', 'general', 'PLN', 152040);
await account('wallet', 'Wallet', 'cash', 'PLN', 23000);
// Its limit is set at the end, from the balance its spending leaves, so it is about 92% in use.
await account('card', 'Credit card', 'credit-card', 'PLN', -154020, { limitCents: 1000000 });
await account('emergency', 'Emergency fund', 'saving', 'PLN', 4800000);
await account('holiday', 'Holiday savings', 'saving', 'EUR', 95000);
await account('gift', 'Gift cards', 'bonus', 'PLN', 15000);
await account('insurance', 'Life insurance', 'insurance', 'PLN', 0);
await account('broker', 'Brokerage', 'investment', 'USD', 2540000);
await account('mortgage', 'Mortgage', 'loan', 'PLN', -41235075);
// 3,360 of a 3,000 limit: 112%, "over limit".
await account('overdraft', 'Overdraft line', 'overdraft', 'PLN', -336000, { limitCents: 300000 });
await account('crypto', 'Cold wallet', 'crypto', 'PLN', 312000);
await account('car', 'Car', 'vehicle', 'PLN', 3800000);
// Credit utilization: one card per band and state. 750 of 5,000 is 15%; 550 of 1,000 EUR is 55%, its row in EUR; a
// card in credit uses 0%. The excluded and the archived card have limits and are left out.
await account('travelCard', 'Travel card', 'credit-card', 'PLN', -75000, { limitCents: 500000 });
await account('euroCard', 'Euro card', 'credit-card', 'EUR', -55000, { limitCents: 100000 });
await account('storeCard', 'Store card', 'credit-card', 'PLN', 12000, { limitCents: 200000 });
await account('businessCard', 'Business card', 'credit-card', 'PLN', -40000, {
  limitCents: 100000,
  excludeFromStats: true,
});
await account('oldCard', 'Old card', 'credit-card', 'PLN', 0, { limitCents: 100000 });
await call('PATCH', `/api/accounts/${acc.oldCard!.id}`, { status: 'archived' });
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
  // A 12-digit debt on an 11-digit limit.
  await account('platinum', 'Platinum card', 'credit-card', 'PLN', -12345678901234, { limitCents: 9876543210987 });
  // A long account name in a currency with no rate in local D1, for the recurring payments on it.
  await account('lisbon', 'Holiday savings for the Lisbon trip with the whole family', 'saving', 'EUR', 0);
}

let transactions = 0;
/** The id, time and type of every transaction, so the newest expenses can get payees and tags at the end. */
const created: { id: string; time: string; type: 'income' | 'expense' }[] = [];
async function tx(
  key: string,
  type: 'income' | 'expense',
  cents: number,
  day: string,
  category?: string,
  note?: string,
) {
  const { id: accountId, currency } = acc[key]!;
  const time = at(day);
  const { id } = await call('POST', '/api/transactions', {
    accountId,
    type,
    amount: money(cents),
    refAmount: currency === 'PLN' ? undefined : ref(currency, cents),
    time,
    categoryId: category ? cat[category] : null,
    note: note ?? null,
  });
  created.push({ id, time, type });
  transactions++;
  return id;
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
// 90% of the Health line, and spending on the Gifts line, which has nothing assigned this month.
await tx('everyday', 'expense', 18000, dayOf(0, 1), 'Health', 'Dentist');
await tx('card', 'expense', 15000, dayOf(0, 1), 'Shopping', 'Birthday present');
// Today: groceries, and a payment with a payee and no category, which no budget line claims ("Not in any line").
await tx('card', 'expense', 8999, today, 'Groceries');
const kiosk = await tx('wallet', 'expense', 1250, today);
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
// Eight lines, so the Dashboard shows six and "2 more on Budget": Transport over, Health at 90%, Gifts with nothing
// assigned and some spending, Education and Fun well under. "Other" and payments with no category are in no line.
cat.Education = (await call('POST', '/api/categories', { name: 'Education', color: '#6366f1' })).id;
await budgetLine('Food', ['Food & drinks', 'Groceries', 'Restaurants'], 140000);
await budgetLine('Housing', ['Housing', 'Utilities'], 410000);
await budgetLine('Transport', ['Transport'], 30000);
await budgetLine('Fun', ['Entertainment'], 15000);
await budgetLine(extreme ? kids : 'Kids', [kids], 80000);
await budgetLine('Health', ['Health'], 20000);
await budgetLine('Gifts', ['Shopping'], 0);
await budgetLine('Education', ['Education'], 30000);
if (extreme) {
  const longLine = 'Konstantynopolitańczykowianeczkabudżetowanajdłuższa';
  cat[longLine] = (await call('POST', '/api/categories', { name: longLine, color: '#a855f7' })).id;
  await budgetLine(longLine, [longLine], 9876543210987);
  // 11 digits spent this month, today, so it is also among the newest transactions.
  await tx('huge', 'expense', 9876543200000, today, longLine);
}

async function goal(goalName: string, cents: number, targetDate: string | null, accounts: object[]) {
  const { id } = await call('POST', '/api/goals', {
    name: goalName,
    currencyCode: 'PLN',
    targetAmount: money(cents),
    targetDate,
  });
  if (accounts.length) await call('PUT', `/api/goals/${id}/accounts`, { accounts });
  return id;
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
// Backed by the EUR account, which has no rate in local D1, so it counts as zero ("no exchange rate").
await goal('Lisbon trip', 800000, dayOf(6, 1), [share('holiday', '100')]);
// In progress with no target date.
await goal('New bike', 300000, null, [share('wallet', '50')]);
// Seven active goals ("1 more on Goals") and a paused one, which the Dashboard leaves out.
const piano = await goal('Piano lessons', 200000, null, []);
await call('PATCH', `/api/goals/${piano}`, { status: 'paused' });
if (extreme) await goal('Konstantynopolitańczykowianeczkacelowanajdłuższa', 98765432109876, dayOf(12, 1), []);

type Rule = { id: string; nextDate: string | null };
const recurring = (body: Record<string, unknown>) => call<Rule>('POST', '/api/recurring', { interval: 1, ...body });
/** Skips a rule's occurrences before today: the seeded transactions already hold them. */
async function upToDate(rule: Rule) {
  let next = rule.nextDate;
  while (next !== null && next < today) next = (await call<Rule>('POST', `/api/recurring/${rule.id}/skip`)).nextDate;
}
await upToDate(
  await recurring({
    name: 'Rent',
    accountId: acc.main!.id,
    categoryId: cat.Housing,
    type: 'expense',
    amount: '3200.00',
    unit: 'month',
    startDate: dayOf(-5, 2),
  }),
);
await upToDate(
  await recurring({
    name: 'Salary',
    accountId: acc.main!.id,
    categoryId: cat.Income,
    type: 'income',
    amount: '9450.00',
    unit: 'month',
    startDate: dayOf(-5, 1),
  }),
);
await upToDate(
  await recurring({
    name: 'Streaming',
    accountId: acc.card!.id,
    categoryId: cat.Entertainment,
    type: 'expense',
    amount: '59.99',
    unit: 'month',
    startDate: dayOf(-5, 20),
  }),
);
// Its one past occurrence is left unrecorded, so it is overdue.
await recurring({
  name: 'Car insurance',
  accountId: acc.main!.id,
  type: 'expense',
  amount: '1890.00',
  unit: 'year',
  startDate: dayOf(-1, 15),
});
await upToDate(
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
  }),
);
// Due in 2 days ("due soon"), income in the window, and a EUR payment with no rate in local D1 ("no exchange rate").
await recurring({
  name: 'Internet',
  accountId: acc.main!.id,
  categoryId: cat.Housing,
  type: 'expense',
  amount: '79.00',
  unit: 'month',
  startDate: addDays(today, 2),
});
await recurring({
  name: 'Tutoring',
  accountId: acc.everyday!.id,
  categoryId: cat.Income,
  type: 'income',
  amount: '600.00',
  unit: 'month',
  startDate: addDays(today, 20),
});
await recurring({
  name: 'Lisbon flat deposit',
  accountId: acc.holiday!.id,
  type: 'expense',
  amount: '250.00',
  unit: 'month',
  startDate: addDays(today, 10),
});
if (extreme) {
  await recurring({
    name: 'Coffee',
    accountId: acc.wallet!.id,
    categoryId: cat['Food & drinks'],
    type: 'expense',
    amount: '14.50',
    unit: 'day',
    startDate: today,
  });
  // Overdue since yesterday, so they lead the Dashboard's Recurring table: long account names under the payment's
  // name, one in PLN and one in EUR with no rate ("… · no exchange rate").
  await recurring({
    name: 'Shared bills',
    accountId: acc.joint!.id,
    type: 'expense',
    amount: '420.00',
    unit: 'month',
    startDate: addDays(today, -1),
  });
  await recurring({
    name: 'Lisbon flat cleaning',
    accountId: acc.lisbon!.id,
    type: 'expense',
    amount: '60.00',
    unit: 'month',
    startDate: addDays(today, -1),
  });
  await recurring({
    name: 'Portfolio rebalancing',
    accountId: acc.unbroken!.id,
    type: 'expense',
    amount: '987654321098.76',
    unit: 'month',
    startDate: addDays(today, 5),
  });
}

const tagNames = ['household', 'work', 'reimbursable'];
if (extreme) tagNames.push('reimbursable-for-the-company-trip-to-lisbon', 'kids');
const tag: Record<string, string> = {};
for (const tagName of tagNames) tag[tagName] = (await call('POST', '/api/tags', { name: tagName })).id;
const payeeNames = ['Biedronka', 'Lidl', 'Orlen', 'Żabka'];
if (extreme) payeeNames.push('Swimming club Delfin Warszawa - Ursynow branch, pool entrance from the car park');
const payee: Record<string, string> = {};
for (const payeeName of payeeNames) payee[payeeName] = (await call('POST', '/api/payees', { name: payeeName })).id;

// Payees and tags on the newest expenses, so Latest transactions shows a short and a long payee, one long tag, and
// three or more tags; --extreme uses its long payee and long tag names. Today's payment with no category gets a
// payee. Income never gets a payee, so the salary keeps its own name.
await call('PUT', `/api/transactions/${kiosk}/payee`, { payeeId: payee['Żabka'] });
const newest = created
  .filter((t) => t.type === 'expense' && t.id !== kiosk)
  .sort((a, b) => b.time.localeCompare(a.time))
  .slice(0, 4);
const labels: { payee?: string; tags: string[] }[] = [
  { tags: [extreme ? 'reimbursable-for-the-company-trip-to-lisbon' : 'reimbursable'] },
  { payee: 'Lidl', tags: ['household', 'work'] },
  { payee: extreme ? payeeNames.at(-1)! : 'Orlen', tags: tagNames },
  { tags: ['household'] },
];
for (const [i, { id }] of newest.entries()) {
  const { payee: payeeName, tags } = labels[i]!;
  if (payeeName) await call('PUT', `/api/transactions/${id}/payee`, { payeeId: payee[payeeName] });
  await call('PUT', `/api/transactions/${id}/tags`, { tagIds: tags.map((name) => tag[name]) });
}

// The credit card's limit from the balance its spending left: about 92% in use.
const cardBalance = (await call<{ currentBalance: string }>('GET', `/api/accounts/${acc.card!.id}`)).currentBalance;
const [whole = '0', fraction = ''] = cardBalance.replace('-', '').split('.');
const usedCents = Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2));
await call('PATCH', `/api/accounts/${acc.card!.id}`, { creditLimit: money(Math.round((usedCents * 100) / 92)) });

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
