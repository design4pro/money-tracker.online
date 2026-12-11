import Big from 'big.js';

import { DEFAULT_CATEGORIES } from '@mt/db';
import {
  autoAddMatches,
  descendantIds,
  nextOccurrenceAfter,
  trackerFigures,
  trackerMemberRows,
  type RecurrenceUnit,
  type RecurringKind,
  type TrackerMember,
} from '@mt/shared';

import type { ParsedBackup } from './restore';

/** How many months of history, counting the current one, the sample ledger covers. */
export const SAMPLE_MONTHS = 36;

/** The base currency of the sample ledger; every other amount is priced into it. */
export const SAMPLE_BASE_CURRENCY = 'USD';

/** A currency with no stored rate to the base currency on a day the sample ledger needs one. */
export class MissingRateError extends Error {}

export interface SampleDataOptions {
  /** The current day, `YYYY-MM-DD` (UTC). History runs back from it and planned rows lie after it. */
  today: string;
  /** Same day and seed give the same document, apart from the ids the factory returns. */
  seed: number;
  /** A fresh id per call: ids are global, so two sample ledgers must never share one. */
  newId: () => string;
  /** The value of an amount in the base currency on the day of `time`, or null without a rate: the lookup every write uses. */
  convert: (p: { currencyCode: string; amount: string; time: Date }) => Promise<string | null>;
}

type Row = Record<string, unknown>;
type TableKey = ParsedBackup['tables'][number]['key'];

/** A small deterministic generator (mulberry32): numbers in `[0, 1)`. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function random(seed: number) {
  const next = mulberry32(seed);
  return {
    /** An integer in `min..max`, both included. */
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    chance: (p: number) => next() < p,
  };
}

/**
 * Ids that repeat: the same `seed` and `salt` give the same sequence of 32 hex characters (the shape of a UUID without
 * dashes). Ids are global, so two ledgers in one database need different salts; a run on a fresh database can fix one
 * and get the same ids every time.
 */
export function seededIds(seed: number, salt: string): () => string {
  let hash = 0x811c9dc5;
  for (const char of `${seed}:${salt}`) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
  const next = mulberry32(hash);
  return () =>
    Array.from({ length: 4 }, () =>
      Math.floor(next() * 4294967296)
        .toString(16)
        .padStart(8, '0'),
    ).join('');
}

/** `cents / 100` as a decimal string with two digits. */
const decimal = (cents: number) => new Big(cents).div(100).toFixed(2);

const dayOf = (time: Date) => time.toISOString().slice(0, 10);
const noon = (day: string) => new Date(`${day}T12:00:00.000Z`);
const pad = (n: number) => String(n).padStart(2, '0');
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The day `months` months from `day`, on the same day of the month or the last one of a shorter month. */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${pad(month)}-${pad(Math.min(d, daysIn(year, month)))}`;
}

function addDays(day: string, days: number): string {
  return dayOf(new Date(noon(day).getTime() + days * 86_400_000));
}

interface Account {
  id: string;
  name: string;
  currencyCode: string;
  /** An account that cannot go below zero skips a spend it cannot cover. */
  floor: boolean;
  balance: Big;
  refBalance: Big;
}

interface Tx {
  account: Account;
  type: 'income' | 'expense';
  amount: string;
  day: string;
  category?: string | null;
  payee?: string;
  note?: string;
  paymentType?: string;
  planned?: boolean;
  excluded?: boolean;
  recurring?: { id: string; date: string };
  tags?: string[];
}

interface Rule {
  id: string;
  occurrences: string[];
  nextDate: string | null;
  name: string;
  account: Account;
  category: string;
  payee: string;
  type: 'income' | 'expense';
  amount: string;
  unit: RecurrenceUnit;
  startDate: string;
  autoRecord: boolean;
  paymentType: string;
  kind: RecurringKind;
  /** Null means the account's currency. */
  currencyCode: string | null;
  /** The amount is an estimate: each payment has its own. */
  variableAmount: boolean;
  endDate: string | null;
}

/**
 * The sample ledger as a restore document (the `ParsedBackup` that `restoreStatements` applies): base USD, accounts in
 * USD, PLN and EUR, 36 months of transactions with transfers, splits, planned and excluded rows, a transaction group,
 * a budget, goals, preferences, recurring payments (among them a variable bill, an installment and one in euros) and a
 * monthly internet bill that no recurring payment covers, so it is suggested as one. Pure apart from `newId` and
 * `convert`: amounts are decimal strings built with big.js and every date is relative to `today`.
 */
export async function buildSampleBackup(options: SampleDataOptions): Promise<ParsedBackup> {
  const { today, newId, convert } = options;
  const rng = random(options.seed);
  const tables = new Map<TableKey, Row[]>();
  // Each transaction of a day gets the next minute after noon, so lists sorted by time never fall back to the ids.
  const used = new Map<string, number>();
  const slot = (day: string): Date => {
    const n = used.get(day) ?? 0;
    used.set(day, n + 1);
    return new Date(noon(day).getTime() + n * 60_000);
  };
  const add = (key: TableKey, row: Row): Row => {
    const list = tables.get(key) ?? [];
    list.push(row);
    tables.set(key, list);
    return row;
  };

  const firstDay = addMonths(`${today.slice(0, 8)}01`, -(SAMPLE_MONTHS - 1));
  const rule = (
    name: string,
    account: Account,
    category: string,
    payee: string,
    type: 'income' | 'expense',
    amount: string,
    unit: RecurrenceUnit,
    dayOfMonth: number,
    autoRecord: boolean,
    paymentType: string,
    extra: Partial<Pick<Rule, 'kind' | 'currencyCode' | 'variableAmount' | 'startDate' | 'endDate'>> = {},
  ): Rule => ({
    id: '',
    occurrences: [],
    nextDate: null,
    name,
    account,
    category,
    payee,
    type,
    amount,
    unit,
    startDate: `${firstDay.slice(0, 8)}${pad(dayOfMonth)}`,
    autoRecord,
    paymentType,
    kind: 'subscription',
    currencyCode: null,
    variableAmount: false,
    endDate: null,
    ...extra,
  });
  const price = async (currencyCode: string, amount: string, day: string): Promise<string> => {
    const value = await convert({ currencyCode, amount, time: noon(day) });
    if (value === null) throw new MissingRateError(`no rate ${currencyCode}/${SAMPLE_BASE_CURRENCY} on ${day}`);
    return value;
  };

  // Categories: the defaults, then a few nested ones the user added.
  const categoryIds = new Map<string, string>();
  const category = (name: string, color: string, parent: string | null, key: string | null) => {
    const id = newId();
    categoryIds.set(name, id);
    add('categories', {
      id,
      name,
      color,
      icon: null,
      key,
      type: 'custom',
      parentId: parent ? categoryIds.get(parent)! : null,
      archived: false,
    });
  };
  const nameOfKey = new Map(DEFAULT_CATEGORIES.map((c) => [c.key, c.name]));
  for (const c of DEFAULT_CATEGORIES) category(c.name, c.color, c.parent ? nameOfKey.get(c.parent)! : null, c.key);
  category('Rent', '#38bdf8', 'Housing', null);
  category('Utilities', '#7dd3fc', 'Housing', null);
  category('Fuel', '#a78bfa', 'Transport', null);
  category('Subscriptions', '#facc15', 'Entertainment', null);
  category('Salary', '#4ade80', 'Income', null);
  category('Interest', '#86efac', 'Income', null);
  const cat = (name: string) => categoryIds.get(name)!;

  // Payees with the spellings a bank prints.
  const payeeIds = new Map<string, string>();
  const payees: [string, string[]][] = [
    ['Northwind Ltd', ['NORTHWIND PAYROLL']],
    ['Maple Street Estates', ['MAPLE ST ESTATES RENT']],
    ['Green Basket', ['GREEN BASKET #214', 'GREENBASKET']],
    ['Corner Market', []],
    ["Luigi's Kitchen", ['LUIGIS KITCHEN']],
    ['Cafe Aurora', []],
    ['City Transit', ['CITY TRANSIT PASS']],
    ['Fuel Stop', ['FUELSTOP 0457']],
    ['Pixel Store', ['PIXELSTORE.COM']],
    ['HomeNest', []],
    ['StreamBox', ['STREAMBOX SUBSCR']],
    ['FitClub', []],
    ['Dr. Novak Clinic', []],
    ['Bright Energy', ['BRIGHT ENERGY SA']],
    ['FiberNet', []],
    ['Cinema Palace', []],
    ['Savings Bank', []],
    ['AirSky', ['AIRSKY AIR']],
    ['Hotel Lido', []],
    ['Local Bazaar', []],
    ['Pharmacy Plus', []],
    ['Roadside Insure', []],
    ['SkyVault', []],
  ];
  for (const [name, aliases] of payees) {
    const id = newId();
    payeeIds.set(name, id);
    add('payees', { id, name });
    for (const alias of aliases) add('payeeAliases', { id: newId(), payeeId: id, alias });
  }

  const tagIds = new Map<string, string>();
  for (const [name, color] of [
    ['Vacation', '#0ea5e9'],
    ['Work', '#8b5cf6'],
    ['Gift', '#ec4899'],
  ] as const) {
    const id = newId();
    tagIds.set(name, id);
    add('tags', { id, name, color });
  }

  for (const currencyCode of ['USD', 'EUR', 'PLN']) add('currencies', { currencyCode });

  // Accounts: the document states each balance, so it is accumulated while the transactions are written.
  const accountRows: { account: Account; row: Row }[] = [];
  const openAccount = async (
    name: string,
    category: string,
    currencyCode: string,
    initial: string,
    creditLimit: string,
    floor: boolean,
  ) => {
    const refInitial = await price(currencyCode, initial, firstDay);
    const account: Account = {
      id: newId(),
      name,
      currencyCode,
      floor,
      balance: new Big(initial),
      refBalance: new Big(refInitial),
    };
    const created = noon(firstDay);
    const row = add('accounts', {
      id: account.id,
      name,
      category,
      status: 'active',
      currencyCode,
      initialBalance: initial,
      refInitialBalance: refInitial,
      currentBalance: initial,
      refCurrentBalance: refInitial,
      creditLimit,
      refCreditLimit: await price(currencyCode, creditLimit, today),
      excludeFromStats: false,
      version: 0,
      createdAt: created,
      updatedAt: created,
    });
    accountRows.push({ account, row });
    return account;
  };
  const checking = await openAccount('Everyday account', 'current-account', 'USD', '2400.00', '0', true);
  const savings = await openAccount('Savings', 'saving', 'USD', '6000.00', '0', true);
  const cash = await openAccount('Cash wallet', 'cash', 'PLN', '450.00', '0', true);
  const card = await openAccount('Travel card', 'credit-card', 'EUR', '0', '3000.00', false);

  /** Writes one real or planned transaction; false when the account cannot cover it. */
  const post = async (tx: Tx, ids: { transferId?: string; refAmount?: string } = {}): Promise<boolean> => {
    const { account } = tx;
    const sign = tx.type === 'income' ? 1 : -1;
    const real = !tx.planned;
    if (real && account.floor && sign < 0 && account.balance.lt(tx.amount)) return false;
    const refAmount = ids.refAmount ?? (await price(account.currencyCode, tx.amount, tx.day));
    if (real) {
      account.balance = account.balance.plus(new Big(tx.amount).times(sign));
      account.refBalance = account.refBalance.plus(new Big(refAmount).times(sign));
    }
    const time = slot(tx.day);
    const id = newId();
    add('transactions', {
      id,
      accountId: account.id,
      categoryId: tx.category ? cat(tx.category) : null,
      payeeId: tx.payee ? payeeIds.get(tx.payee)! : null,
      currencyCode: account.currencyCode,
      amount: tx.amount,
      refAmount,
      type: tx.type,
      paymentType: tx.paymentType ?? (ids.transferId ? 'bankTransfer' : 'debitCard'),
      transferNature: ids.transferId ? 'transfer_between_user_accounts' : 'not_transfer',
      transferId: ids.transferId ?? null,
      recurringId: tx.recurring?.id ?? null,
      occurrenceDate: tx.recurring?.date ?? null,
      time,
      note: tx.note ?? null,
      isPlanned: tx.planned ?? false,
      excludeFromStats: tx.excluded ?? false,
      deletedAt: null,
      createdAt: time,
      updatedAt: time,
    });
    for (const name of tx.tags ?? []) add('transactionTags', { transactionId: id, tagId: tagIds.get(name)! });
    return true;
  };
  const spend = (
    account: Account,
    day: string,
    category: string,
    payee: string,
    cents: number,
    extra: Partial<Tx> = {},
  ) => post({ account, type: 'expense', amount: decimal(cents), day, category, payee, ...extra });

  /** Moves money between two accounts: both legs carry the value of the anchor leg in the base currency. */
  const transfer = async (
    from: Account,
    to: Account,
    day: string,
    anchor: 'from' | 'to',
    amount: string,
    note: string,
  ): Promise<boolean> => {
    const anchored = anchor === 'from' ? from : to;
    const ref = await price(anchored.currencyCode, amount, day);
    // Only the base currency is converted by value; every sample transfer has the base currency on one side.
    const other = anchor === 'from' ? to : from;
    if (other.currencyCode !== SAMPLE_BASE_CURRENCY && anchored.currencyCode !== SAMPLE_BASE_CURRENCY) {
      throw new Error('a sample transfer needs the base currency on one side');
    }
    const otherAmount = other.currencyCode === SAMPLE_BASE_CURRENCY ? ref : amount;
    const fromAmount = anchor === 'from' ? amount : otherAmount;
    const toAmount = anchor === 'to' ? amount : otherAmount;
    if (from.floor && from.balance.lt(fromAmount)) return false;
    const transferId = newId();
    const shared = { day, note, paymentType: 'bankTransfer' };
    await post({ ...shared, account: from, type: 'expense', amount: fromAmount }, { transferId, refAmount: ref });
    await post({ ...shared, account: to, type: 'income', amount: toAmount }, { transferId, refAmount: ref });
    return true;
  };

  // Recurring payments: each occurrence up to today is recorded in its month, the rule waits on the next one.
  const electricity = rule(
    'Electricity',
    checking,
    'Utilities',
    'Bright Energy',
    'expense',
    '100.00',
    'month',
    12,
    false,
    'bankTransfer',
    { kind: 'bill', variableAmount: true },
  );
  // Twelve monthly payments, the first one eight months back.
  const phoneStart = addMonths(`${today.slice(0, 8)}24`, -8);
  const rules: Rule[] = [
    electricity,
    rule('New phone', checking, 'Shopping', 'Pixel Store', 'expense', '45.00', 'month', 24, false, 'debitCard', {
      kind: 'installment',
      startDate: phoneStart,
      endDate: addMonths(phoneStart, 11),
    }),
    rule('Cloud storage', checking, 'Subscriptions', 'SkyVault', 'expense', '9.99', 'month', 22, false, 'debitCard', {
      currencyCode: 'EUR',
    }),
    rule('Salary', checking, 'Salary', 'Northwind Ltd', 'income', '4600.00', 'month', 1, true, 'bankTransfer'),
    rule('Rent', checking, 'Rent', 'Maple Street Estates', 'expense', '1450.00', 'month', 3, true, 'bankTransfer'),
    rule('Gym', checking, 'Health', 'FitClub', 'expense', '39.00', 'month', 15, false, 'debitCard'),
    rule('Streaming', card, 'Subscriptions', 'StreamBox', 'expense', '12.99', 'month', 8, false, 'creditCard'),
    rule(
      'Car insurance',
      checking,
      'Transport',
      'Roadside Insure',
      'expense',
      '480.00',
      'year',
      20,
      false,
      'bankTransfer',
    ),
  ];
  for (const r of rules) {
    r.id = newId();
    for (let day: string | null = r.startDate; day && day <= today;) {
      r.occurrences.push(day);
      r.nextDate = nextOccurrenceAfter({ startDate: r.startDate, unit: r.unit, interval: 1 }, day, r.endDate);
      day = r.nextDate;
    }
    add('recurringPayments', {
      id: r.id,
      name: r.name,
      accountId: r.account.id,
      categoryId: cat(r.category),
      type: r.type,
      kind: r.kind,
      amount: r.amount,
      currencyCode: r.currencyCode,
      variableAmount: r.variableAmount,
      note: null,
      unit: r.unit,
      interval: 1,
      startDate: r.startDate,
      endDate: r.endDate,
      nextDate: r.nextDate,
      autoRecord: r.autoRecord,
      status: 'active',
    });
  }

  // The months, oldest first. Days after today are left out of the current month.
  const [todayYear, , todayDay] = today.split('-').map(Number) as [number, number, number];
  for (let back = SAMPLE_MONTHS - 1; back >= 0; back -= 1) {
    const first = addMonths(`${today.slice(0, 8)}01`, -back);
    const [year, month] = first.split('-').map(Number) as [number, number];
    const last = back === 0 ? todayDay : daysIn(year, month);
    const dayIn = (d: number) => `${first.slice(0, 8)}${pad(Math.min(d, last))}`;
    const reached = (d: number) => d <= last;
    const randomDay = () => dayIn(rng.int(1, last));

    // The electricity payments each have their own amount and are written below.
    for (const r of rules.filter((x) => x !== electricity)) {
      for (const day of r.occurrences.filter((d) => d.startsWith(first.slice(0, 7)))) {
        await post({
          account: r.account,
          type: r.type,
          // A rule in another currency is only paid from a base currency account, so its price is the account's amount.
          amount: r.currencyCode ? await price(r.currencyCode, r.amount, day) : r.amount,
          day,
          category: r.category,
          payee: r.payee,
          note: r.name,
          paymentType: r.paymentType,
          recurring: { id: r.id, date: day },
        });
      }
    }

    if (reached(12))
      await spend(electricity.account, dayIn(12), electricity.category, electricity.payee, rng.int(7000, 13000), {
        note: electricity.name,
        paymentType: electricity.paymentType,
        recurring: { id: electricity.id, date: dayIn(12) },
      });
    if (reached(18))
      await spend(checking, dayIn(18), 'Utilities', 'FiberNet', 4900, {
        note: 'FiberNet internet',
        paymentType: 'bankTransfer',
      });
    for (let i = rng.int(6, 8); i > 0; i -= 1) {
      await spend(
        checking,
        randomDay(),
        'Groceries',
        rng.chance(0.7) ? 'Green Basket' : 'Corner Market',
        rng.int(2500, 9500),
      );
    }
    for (let i = rng.int(3, 5); i > 0; i -= 1) {
      await spend(
        checking,
        randomDay(),
        'Restaurants',
        rng.chance(0.6) ? "Luigi's Kitchen" : 'Cafe Aurora',
        rng.int(1400, 6800),
      );
    }
    for (let i = 0; i < 2; i += 1) await spend(checking, randomDay(), 'Fuel', 'Fuel Stop', rng.int(3800, 7200));
    if (reached(5))
      await spend(checking, dayIn(5), 'Transport', 'City Transit', rng.int(3000, 4500), {
        paymentType: 'bankTransfer',
      });
    for (let i = rng.int(1, 2); i > 0; i -= 1) {
      const payee = rng.chance(0.5) ? 'Pixel Store' : 'HomeNest';
      await spend(checking, randomDay(), 'Shopping', payee, rng.int(2000, 18000), { paymentType: 'webPayment' });
    }
    for (let i = rng.int(1, 2); i > 0; i -= 1)
      await spend(checking, randomDay(), 'Entertainment', 'Cinema Palace', rng.int(1200, 3500));
    if (rng.chance(0.25)) {
      await spend(
        checking,
        randomDay(),
        'Health',
        rng.chance(0.5) ? 'Pharmacy Plus' : 'Dr. Novak Clinic',
        rng.int(2000, 9000),
      );
    }

    if (reached(26)) await transfer(checking, savings, dayIn(26), 'from', '600.00', 'Monthly savings');
    if (reached(28)) {
      await post({
        account: savings,
        type: 'income',
        amount: decimal(rng.int(1800, 3200)),
        day: dayIn(28),
        category: 'Interest',
        payee: 'Savings Bank',
        note: 'Interest',
        paymentType: 'bankTransfer',
      });
    }
    if (reached(4)) await transfer(checking, cash, dayIn(4), 'to', '300.00', 'Cash top-up');
    for (let i = rng.int(6, 8); i > 0; i -= 1) {
      const kind = rng.int(0, 2);
      const [category, payee] =
        kind === 0
          ? (['Groceries', 'Local Bazaar'] as const)
          : kind === 1
            ? (['Restaurants', 'Cafe Aurora'] as const)
            : (['Transport', 'City Transit'] as const);
      await spend(cash, randomDay(), category, payee, rng.int(1500, 7000), { paymentType: 'cash' });
    }

    // The card: what is owed from the months before is paid on the 5th, this month's spending stays open.
    const owed = card.balance.neg();
    if (back < SAMPLE_MONTHS - 1 && reached(5) && owed.gt(0)) {
      await transfer(checking, card, dayIn(5), 'to', owed.toFixed(2), 'Card payment');
    }
    const cardSpend = (day: string, category: string, payee: string, cents: number, tags: string[] = []) =>
      spend(card, day, category, payee, cents, { paymentType: 'creditCard', tags });
    for (let i = rng.int(2, 4); i > 0; i -= 1) {
      await cardSpend(
        randomDay(),
        'Restaurants',
        rng.chance(0.5) ? 'Cafe Aurora' : "Luigi's Kitchen",
        rng.int(1500, 7000),
      );
    }
    for (let i = rng.int(1, 2); i > 0; i -= 1)
      await cardSpend(randomDay(), 'Shopping', 'Pixel Store', rng.int(2000, 14000));
    if (rng.chance(0.3)) await cardSpend(randomDay(), 'Transport', 'AirSky', rng.int(8000, 32000), ['Vacation']);
    if (rng.chance(0.2)) await cardSpend(randomDay(), 'Housing', 'Hotel Lido', rng.int(12000, 40000), ['Vacation']);
    if (back === 0) await cardSpend(dayIn(last), 'Shopping', 'Pixel Store', 42000);
  }

  // Everything below is a handful of rows that make the other screens worth looking at.
  const monthAgo = (months: number, d: number) => addMonths(`${today.slice(0, 8)}${pad(d)}`, -months);
  await spend(checking, monthAgo(3, 9), 'Food & drinks', 'Cafe Aurora', 6400, {
    note: 'Team lunch, reimbursed',
    excluded: true,
    tags: ['Work'],
  });
  await post({
    account: checking,
    type: 'income',
    amount: '64.00',
    day: monthAgo(3, 14),
    category: 'Other',
    payee: 'Northwind Ltd',
    note: 'Lunch reimbursement',
    excluded: true,
    tags: ['Work'],
    paymentType: 'bankTransfer',
  });
  await spend(checking, monthAgo(8, 11), 'Shopping', 'HomeNest', 8900, { note: 'Birthday present', tags: ['Gift'] });
  await spend(card, monthAgo(1, 7), 'Entertainment', 'Cinema Palace', 4500, {
    note: 'Concert tickets',
    tags: ['Gift'],
    paymentType: 'creditCard',
  });
  for (const [offset, category, payee, cents, note] of [
    [9, 'Health', 'Dr. Novak Clinic', 18000, 'Dental check-up'],
    [14, 'Entertainment', 'Cinema Palace', 6000, 'Festival tickets'],
    [20, 'Transport', 'Fuel Stop', 25000, 'Car service'],
  ] as const) {
    await spend(checking, addDays(today, offset), category, payee, cents, { planned: true, note });
  }

  // A few large grocery shops are split between groceries and household shopping.
  const transactions = tables.get('transactions') ?? [];
  const splittable = transactions.filter(
    (t) => t.categoryId === cat('Groceries') && t.payeeId === payeeIds.get('Green Basket'),
  );
  for (const [index, tx] of splittable
    .filter((_, i) => i % 23 === 11)
    .slice(0, 5)
    .entries()) {
    const total = new Big(tx.amount as string);
    const groceries = total.times(0.7).round(2);
    tx.categoryId = null;
    add('transactionSplits', {
      id: newId(),
      transactionId: tx.id,
      categoryId: cat('Groceries'),
      amount: groceries.toFixed(2),
      note: null,
      position: 0,
    });
    add('transactionSplits', {
      id: newId(),
      transactionId: tx.id,
      categoryId: cat('Shopping'),
      amount: total.minus(groceries).toFixed(2),
      note: `Household ${index + 1}`,
      position: 1,
    });
  }

  // A weekend trip that ends today, bought in two currencies; a transaction group and a hand-picked tracker both hold
  // exactly these rows. It is written last, so its newest row leads the Latest transactions.
  const trip = 'Kraków: ';
  const tripDay = (back: number) => addDays(today, -back);
  if (cash.balance.lt(150)) await transfer(checking, cash, tripDay(3), 'to', '200.00', 'Cash for Kraków');
  await post({
    account: card,
    type: 'expense',
    amount: '180.00',
    day: tripDay(2),
    category: 'Housing',
    payee: 'Hotel Lido',
    note: `${trip}hotel`,
    paymentType: 'creditCard',
    tags: ['Vacation'],
  });
  await post({
    account: card,
    type: 'expense',
    amount: '95.00',
    day: tripDay(2),
    category: 'Transport',
    payee: 'AirSky',
    note: `${trip}flight`,
    paymentType: 'creditCard',
    tags: ['Vacation'],
  });
  await spend(cash, tripDay(1), 'Shopping', 'Local Bazaar', 6000, { note: `${trip}souvenirs`, paymentType: 'cash' });
  await spend(cash, tripDay(0), 'Transport', 'City Transit', 2400, {
    note: `${trip}tram tickets`,
    paymentType: 'cash',
  });
  const tripRows = (tables.get('transactions') ?? []).filter(
    (t) => typeof t.note === 'string' && t.note.startsWith(trip),
  );
  const tripGroupId = newId();
  const tripCreated = noon(today);
  add('transactionGroups', {
    id: tripGroupId,
    name: 'Weekend in Kraków',
    note: null,
    createdAt: tripCreated,
    updatedAt: tripCreated,
  });
  for (const tx of tripRows) add('transactionGroupItems', { transactionId: tx.id, groupId: tripGroupId });

  // Budget: one line per everyday category, assigned for the last two years and the month ahead.
  const groupIds = { Everyday: newId(), Life: newId() };
  for (const [name, id] of Object.entries(groupIds)) add('budgetLineGroups', { id, name });
  const lines: [string, string, 'none' | 'floor' | 'signed', number, keyof typeof groupIds][] = [
    ['Groceries', 'Groceries', 'none', 48000, 'Everyday'],
    ['Eating out', 'Restaurants', 'floor', 30000, 'Everyday'],
    ['Transport', 'Transport', 'none', 26000, 'Everyday'],
    ['Fun', 'Entertainment', 'none', 16000, 'Life'],
    ['Shopping', 'Shopping', 'none', 30000, 'Life'],
  ];
  add('budgetMonthNotes', { month: today.slice(0, 7), note: 'Dentist in the second half of the month.' });
  for (const [name, categoryName, carry, cents, groupName] of lines) {
    const lineId = newId();
    add('budgetLines', { id: lineId, name, carry, groupId: groupIds[groupName] });
    add('budgetLineCategories', { lineId, categoryId: cat(categoryName) });
    for (let back = 23; back >= -1; back -= 1) {
      const month = addMonths(`${today.slice(0, 8)}01`, -back).slice(0, 7);
      add('budgetAssignments', { lineId, month, amount: decimal(cents + (back % 3) * 1000) });
    }
  }

  // Goals: each is backed by part of the savings account.
  const goal = (name: string, currencyCode: string, target: string, months: number, link: Row) => {
    const id = newId();
    add('goals', {
      id,
      name,
      currencyCode,
      targetAmount: target,
      targetDate: addMonths(today, months),
      status: 'active',
    });
    add('goalAccounts', { goalId: id, accountId: savings.id, sharePercent: null, fixedAmount: null, ...link });
  };
  goal('Emergency fund', 'USD', '25000.00', 30, { fixedAmount: '8000.00' });
  goal('New laptop', 'USD', '4500.00', 6, { sharePercent: '10.00' });
  goal('Holiday in Italy', 'EUR', '6000.00', 9, { sharePercent: '20.00' });

  // Trackers: two auto-add ones over the last 30 days, with limits worked out from what they hold so the first sits
  // near 70% and the second is over, and the trip picked by hand.
  const categoryNodes = (tables.get('categories') ?? []).map((c) => ({
    id: c.id as string,
    parentId: c.parentId as string | null,
    type: c.type as 'custom' | 'internal',
  }));
  const trackerStart = addDays(today, -29);
  const spentOver = (categoryName: string): Big => {
    const followed = new Set([cat(categoryName), ...descendantIds(cat(categoryName), categoryNodes)]);
    const members: TrackerMember[] = [];
    const hiddenAccounts = new Set(
      (tables.get('accounts') ?? []).filter((a) => a.excludeFromStats).map((a) => a.id as string),
    );
    for (const tx of tables.get('transactions') ?? []) {
      const day = dayOf(tx.time as Date);
      if (
        tx.transferId ||
        tx.isPlanned ||
        tx.excludeFromStats ||
        tx.deletedAt ||
        hiddenAccounts.has(tx.accountId as string)
      )
        continue;
      if (day < trackerStart || day > today) continue;
      const parts = (tables.get('transactionSplits') ?? [])
        .filter((p) => p.transactionId === tx.id)
        .map((p) => ({ categoryId: p.categoryId as string | null, amount: p.amount as string }));
      if (
        !autoAddMatches(
          tx.categoryId as string | null,
          parts.map((p) => p.categoryId),
          followed,
        )
      )
        continue;
      members.push({
        type: tx.type as 'income' | 'expense',
        amount: tx.amount as string,
        refAmount: tx.refAmount as string,
        handPicked: false,
        splits: parts,
      });
    }
    return new Big(trackerFigures({ rows: trackerMemberRows(members, followed), limit: null, rate: null }).spent);
  };
  const trackerTime = noon(today);
  const tracker = (name: string, autoAdd: boolean, extra: Row) => {
    const id = newId();
    const createdAt = new Date(trackerTime.getTime() + (tables.get('trackers')?.length ?? 0) * 60_000);
    add('trackers', {
      id,
      name,
      autoAdd,
      startDate: null,
      endDate: null,
      limitAmount: null,
      limitCurrencyCode: null,
      archivedAt: null,
      createdAt,
      updatedAt: createdAt,
      ...extra,
    });
    return id;
  };
  const window = { startDate: trackerStart, endDate: today, limitCurrencyCode: SAMPLE_BASE_CURRENCY };
  const groceriesSpent = spentOver('Groceries');
  const groceries = tracker('Groceries', true, {
    ...window,
    limitAmount: groceriesSpent.div(0.7).round(0, Big.roundUp).toFixed(),
  });
  add('trackerCategories', { trackerId: groceries, categoryId: cat('Groceries') });
  const belowSpend = spentOver('Restaurants').times(0.8).round(0, Big.roundDown);
  const eatingOut = tracker('Eating out', true, {
    ...window,
    limitAmount: (belowSpend.lt(1) ? new Big(1) : belowSpend).toFixed(),
  });
  add('trackerCategories', { trackerId: eatingOut, categoryId: cat('Restaurants') });
  const weekend = tracker('Weekend in Kraków', false, {});
  for (const tx of tripRows) add('trackerTransactions', { trackerId: weekend, transactionId: tx.id, excluded: false });

  for (const { account, row } of accountRows) {
    row.currentBalance = account.balance.toFixed();
    row.refCurrentBalance = account.refBalance.toFixed();
  }

  const watched = ['Groceries', 'Restaurants', 'Transport', 'Shopping', 'Entertainment', 'Health'].map(cat);
  const settings: Row = {
    baseCurrencyCode: SAMPLE_BASE_CURRENCY,
    includeCreditLimitInStats: false,
    preferences: JSON.stringify({
      watchedCategoryIds: watched,
      fire: {
        withdrawalRatePct: 4,
        expectedReturnPct: 7,
        inflationPct: 2.5,
        targetType: 'regular',
        birthYear: todayYear - 34,
      },
    }),
  };

  const order: TableKey[] = [
    'currencies',
    'categories',
    'payees',
    'payeeAliases',
    'tags',
    'accounts',
    'balances',
    'transactions',
    'transactionTags',
    'transactionSplits',
    'transactionGroups',
    'transactionGroupItems',
    'trackers',
    'trackerCategories',
    'trackerTransactions',
    'budgetLineGroups',
    'budgetLines',
    'budgetLineCategories',
    'budgetAssignments',
    'budgetMonthNotes',
    'goals',
    'goalAccounts',
    'recurringPayments',
    'importBatches',
    'importBatchTransactions',
  ];
  return { settings, tables: order.map((key) => ({ key, rows: tables.get(key) ?? [] })) };
}
