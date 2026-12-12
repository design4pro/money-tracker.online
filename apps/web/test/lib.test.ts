import { afterEach, describe, expect, it, vi } from 'vitest';
import { moneyWidthEm } from '~/components/money';
import { parseAliases } from '~/lib/aliases';
import { missingRateMessage, parseCreditLimit, usesCreditLimit } from '~/lib/credit-limit';
import { monthLabel, shiftMonth } from '~/lib/months';
import { safeRedirectPath } from '~/lib/safe-redirect';
import { barPercent, largest, toSlices } from '~/lib/shares';
import { splitRemainder } from '~/lib/splits';
import { deleteTransferTitle, listedAsCrossCurrency, NOTE_LIMIT, shortenNote, transferName } from '~/lib/transfers';
import { addDays, isOverdue, overdueBefore, upcomingOccurrences } from '~/lib/upcoming';
import { cn } from '~/lib/utils';
import type { FileRoutesByTo } from '~/routeTree.gen';

import type { RecurringPaymentDto, TransactionDto } from '@mt/shared';
import { appPath } from '@mt/shared/app-paths';

describe('deleteTransferTitle', () => {
  const leg = (over: Partial<TransactionDto>): TransactionDto => ({
    id: 'leg',
    accountId: 'main',
    categoryId: null,
    currencyCode: 'PLN',
    amount: '2340.1',
    refAmount: '2340.1',
    type: 'expense',
    time: '2026-12-02T12:00:00.000Z',
    note: null,
    isPlanned: false,
    excludeFromStats: false,
    transferId: 'tr1',
    originalAmount: null,
    originalCurrencyCode: null,
    transferCurrencyCode: 'EUR',
    tagIds: [],
    payeeId: null,
    recurringId: null,
    occurrenceDate: null,
    splits: [],
    groupId: null,
    refund: null,
    ...over,
  });
  /** formatMoney puts a no-break space between the code and the figure. */
  const nb = (text: string) => text.replace(/ /g, ' ');
  const names: Record<string, string> = { main: 'Main current account', card: 'Credit card' };
  const accountName = (id: string) => names[id] ?? id;
  const sent = leg({});
  const received = leg({ id: 'in', accountId: 'card', type: 'income', currencyCode: 'EUR', amount: '540' });

  it('names the transfer by its note when it has one', () => {
    const withNote = { note: 'Rainy day' };
    expect(
      deleteTransferTitle(
        [
          { ...sent, ...withNote },
          { ...received, ...withNote },
        ],
        accountName,
      ),
    ).toBe('Delete transfer “Rainy day”?');
  });

  it('shortens a long note', () => {
    const note = 'Monthly savings for the rainy day fund, moved after payday as agreed with the bank adviser';
    expect(deleteTransferTitle([{ ...sent, note }], accountName)).toBe(
      'Delete transfer “Monthly savings for the rainy day fund, moved after payday…”?',
    );
  });

  it('otherwise names the amount sent and both accounts, whichever leg comes first', () => {
    expect(nb(deleteTransferTitle([received, sent], accountName))).toBe(
      'Delete the transfer of PLN 2,340.10 from Main current account to Credit card?',
    );
  });

  it('leaves the amount out while amounts are hidden', () => {
    const hidden = { amountsHidden: true };
    expect(deleteTransferTitle([received, sent], accountName, hidden)).toBe(
      'Delete the transfer from Main current account to Credit card?',
    );
    expect(deleteTransferTitle([sent], accountName, hidden)).toBe(
      'Delete the transfer sent from Main current account?',
    );
    expect(deleteTransferTitle([received], accountName, hidden)).toBe('Delete the transfer received in Credit card?');
    expect(deleteTransferTitle([{ ...sent, note: 'Rainy day' }], accountName, hidden)).toBe(
      'Delete transfer “Rainy day”?',
    );
  });

  it('says which way the one listed leg moved, with the amount that leg holds', () => {
    expect(nb(deleteTransferTitle([sent], accountName))).toBe(
      'Delete the transfer of PLN 2,340.10 sent from Main current account?',
    );
    expect(nb(deleteTransferTitle([received], accountName))).toBe(
      'Delete the transfer of EUR 540.00 received in Credit card?',
    );
  });
});

describe('transferName', () => {
  const leg = (over: Partial<TransactionDto>): TransactionDto => ({
    id: 'leg',
    accountId: 'main',
    categoryId: null,
    currencyCode: 'USD',
    amount: '2340.1',
    refAmount: '2340.1',
    type: 'expense',
    time: '2026-12-02T12:00:00.000Z',
    note: null,
    isPlanned: false,
    excludeFromStats: false,
    transferId: 'a7dec0ffee0000000000000000000000',
    originalAmount: null,
    originalCurrencyCode: null,
    transferCurrencyCode: 'USD',
    tagIds: [],
    payeeId: null,
    recurringId: null,
    occurrenceDate: null,
    splits: [],
    groupId: null,
    refund: null,
    ...over,
  });
  const nb = (text: string) => text.replace(/\u00a0/g, ' ');
  const accountName = (id: string) => ({ main: 'Main current account', card: 'Credit card' })[id] ?? id;
  const sent = leg({});
  const received = leg({ id: 'in', accountId: 'card', type: 'income' });

  it('names a transfer by its note, then by its amount and accounts, never by its id', () => {
    expect(transferName([{ ...sent, note: 'Rent' }], accountName)).toBe('transfer Rent');
    expect(nb(transferName([received, sent], accountName))).toBe(
      'transfer USD 2,340.10 from Main current account to Credit card',
    );
    expect(nb(transferName([received], accountName))).toBe('transfer USD 2,340.10 received in Credit card');
  });

  it('leaves the amount out while amounts are hidden', () => {
    const hidden = { amountsHidden: true };
    expect(transferName([received, sent], accountName, hidden)).toBe(
      'transfer from Main current account to Credit card',
    );
    expect(transferName([sent], accountName, hidden)).toBe('transfer sent from Main current account');
    expect(transferName([received], accountName, hidden)).toBe('transfer received in Credit card');
    expect(transferName([{ ...sent, note: 'Rent' }], accountName, hidden)).toBe('transfer Rent');
    expect(transferName([received, sent], accountName, { amountsHidden: false })).toMatch(/2,340\.10/);
  });

  it('tells a two-currency transfer from both listed legs', () => {
    expect(listedAsCrossCurrency([sent, received])).toBe(false);
    const euro = { ...received, currencyCode: 'EUR' };
    expect(
      listedAsCrossCurrency([
        { ...sent, transferCurrencyCode: 'EUR' },
        { ...euro, transferCurrencyCode: 'USD' },
      ]),
    ).toBe(true);
  });

  it('tells a two-currency transfer from one listed leg by the currency of the other leg', () => {
    expect(listedAsCrossCurrency([sent])).toBe(false);
    expect(listedAsCrossCurrency([received])).toBe(false);
    expect(listedAsCrossCurrency([{ ...sent, transferCurrencyCode: 'EUR' }])).toBe(true);
    expect(listedAsCrossCurrency([{ ...received, currencyCode: 'EUR', transferCurrencyCode: 'USD' }])).toBe(true);
  });

  it('falls back to the listed legs when the other currency is not given', () => {
    const unknown = { transferCurrencyCode: null };
    expect(listedAsCrossCurrency([{ ...sent, ...unknown }])).toBe(false);
    expect(
      listedAsCrossCurrency([
        { ...sent, ...unknown },
        { ...received, ...unknown, currencyCode: 'EUR' },
      ]),
    ).toBe(true);
  });
});

describe('shortenNote', () => {
  it('keeps a short note', () => {
    expect(shortenNote('Rainy day')).toBe('Rainy day');
  });

  it('keeps a note of exactly the limit', () => {
    const note = 'a'.repeat(NOTE_LIMIT - 5) + ' word';
    expect(note).toHaveLength(NOTE_LIMIT);
    expect(shortenNote(note)).toBe(note);
  });

  it('cuts a long note at the last word break and ends it with an ellipsis', () => {
    const note = 'Savings for the summer holiday in Portugal, booked with the travel agent in March 2026';
    const short = shortenNote(note);
    expect(short).toBe('Savings for the summer holiday in Portugal, booked with the…');
    expect(short.length).toBeLessThanOrEqual(NOTE_LIMIT + 1);
  });

  it('keeps the last whole word when the limit falls just before a space', () => {
    const note = 'a'.repeat(NOTE_LIMIT - 5) + ' word and more';
    expect(shortenNote(note)).toBe('a'.repeat(NOTE_LIMIT - 5) + ' word…');
  });

  it('cuts a long single word inside the word', () => {
    expect(shortenNote('x'.repeat(2048))).toBe('x'.repeat(NOTE_LIMIT) + '…');
  });

  it('puts line breaks and runs of spaces on one line', () => {
    expect(shortenNote('Rent\n\n  for   March')).toBe('Rent for March');
  });

  it('counts and cuts by what reads as one character, so flags and family emoji stay whole', () => {
    const flags = 'x' + '🇵🇹'.repeat(100);
    expect(shortenNote(flags)).toBe('x' + '🇵🇹'.repeat(NOTE_LIMIT - 1) + '…');
    const family = '👨‍👩‍👧';
    expect(shortenNote(family.repeat(NOTE_LIMIT))).toBe(family.repeat(NOTE_LIMIT));
    expect(shortenNote(family.repeat(NOTE_LIMIT + 1))).toBe(family.repeat(NOTE_LIMIT) + '…');
  });

  it('keeps the cut as it is when trimming its punctuation would leave nothing', () => {
    expect(shortenNote('.'.repeat(100))).toBe('.'.repeat(NOTE_LIMIT) + '…');
    expect(shortenNote('- '.repeat(50))).toBe('- '.repeat(NOTE_LIMIT / 2 - 1) + '-…');
  });

  describe('without Intl.Segmenter', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.resetModules();
    });

    it('loads and still shortens notes, counting code points', async () => {
      // Everything else in Intl stays: date and money formats are made when the module loads.
      vi.stubGlobal('Intl', Object.create(Intl, { Segmenter: { value: undefined } }));
      vi.resetModules();
      const fresh = await import('~/lib/transfers');
      expect(fresh.shortenNote('Rainy day')).toBe('Rainy day');
      expect(fresh.shortenNote('Rent\n\n  for   March')).toBe('Rent for March');
      const note = 'Savings for the summer holiday in Portugal, booked with the travel agent in March 2026';
      expect(fresh.shortenNote(note)).toBe('Savings for the summer holiday in Portugal, booked with the…');
      expect(fresh.shortenNote('x'.repeat(2048))).toBe('x'.repeat(NOTE_LIMIT) + '…');
      // A code point is never split: 60 emoji stay whole.
      expect(fresh.shortenNote('😀'.repeat(100))).toBe('😀'.repeat(NOTE_LIMIT) + '…');
      // Code points, not graphemes: a flag is two code points, so 60 of them hold 30 flags.
      expect(fresh.shortenNote('🇵🇹'.repeat(100))).toBe('🇵🇹'.repeat(NOTE_LIMIT / 2) + '…');
    });
  });
});

describe('credit limit', () => {
  it('is edited on credit cards and overdrafts only', () => {
    expect(usesCreditLimit('credit-card')).toBe(true);
    expect(usesCreditLimit('overdraft')).toBe(true);
    expect(usesCreditLimit('general')).toBe(false);
    expect(usesCreditLimit('loan')).toBe(false);
  });

  it('reads a typed limit as a plain decimal of 0 or more, and an empty field as 0', () => {
    expect(parseCreditLimit('1500.50')).toBe('1500.5');
    expect(parseCreditLimit(' 2000 ')).toBe('2000');
    expect(parseCreditLimit('')).toBe('0');
    expect(parseCreditLimit('-0')).toBe('0');
    expect(parseCreditLimit('1e3')).toBe('1000');
    expect(parseCreditLimit('123456789012345678.123456789012345678')).toBe('123456789012345678.123456789012345678');
  });

  it('refuses negative and non-numeric limits', () => {
    expect(parseCreditLimit('-1')).toBeNull();
    expect(parseCreditLimit('abc')).toBeNull();
    expect(parseCreditLimit('1,500.00')).toBeNull();
  });

  it('puts a missing exchange rate in plain words, naming both currencies and what cannot be saved', () => {
    expect(missingRateMessage('no exchange rate EUR/PLN on or before 2026-12-04; send refAmount')).toBe(
      'There is no EUR to PLN exchange rate yet, so the opening balance cannot be saved. Try again tomorrow.',
    );
    for (const message of [
      'no exchange rate EUR/PLN on or before 2026-12-04; send refCreditLimit',
      'no exchange rate EUR/PLN on or before 2026-12-04',
    ]) {
      expect(missingRateMessage(message)).toBe(
        'There is no EUR to PLN exchange rate yet, so the credit limit cannot be saved. Try again tomorrow.',
      );
    }
    expect(missingRateMessage('unknown currency')).toBeUndefined();
  });
});

// Pages a link in an account mail does not lead to: the signed-out pages, the demo entry and the catch-all routes.
type NotMailed = '/login' | '/demo' | '/forgot-password' | '/reset-password' | '/$' | '/api/$';
type Page = Exclude<keyof FileRoutesByTo, NotMailed>;
type Search<P extends Page> = FileRoutesByTo[P]['types']['fullSearchSchema'];
// The free search text is the one parameter a mailed link leaves out.
type Mailed<P extends Page> = Required<Omit<Search<P>, P extends '/transactions' ? 'q' : never>>;

const id = '0123456789abcdef0123456789abcdef';

// Every page of the route tree with every search parameter it reads. The type stops the typecheck on a new route or
// parameter until it is listed here, and the test then fails until `appPath` keeps it.
const pages: { [P in Page]: Mailed<P> } = {
  '/': {},
  '/accounts': { add: true },
  '/analytics': { month: '2026-01', from: '2026-01-01', to: '2026-03-31', granularity: 'week' },
  '/analytics/net-worth': { month: '2026-01', from: '2026-01-01', to: '2026-03-31', granularity: 'week' },
  '/analytics/reports': {
    month: '2026-01',
    from: '2026-01-01',
    to: '2026-03-31',
    granularity: 'week',
    rows: 'subcategory',
    measure: 'income',
    sort: 'total',
    order: 'asc',
    heatmap: true,
    change: true,
  },
  '/budget': { month: '2026-01' },
  '/categories': {},
  '/dashboard': { month: '2026-01', months: 12, account: id },
  '/data': {},
  '/goals': {},
  '/payees': {},
  '/recurring': {},
  '/settings': {},
  '/settings/categories': {},
  '/settings/data': {},
  '/settings/payees': {},
  '/settings/sign-in': {},
  '/settings/tags': {},
  '/settings/templates': {},
  '/tags': {},
  '/trackers': {},
  '/transaction-groups': {},
  '/transactions/automations': {},
  '/transactions': {
    accountId: id,
    categoryId: id,
    tagId: id,
    payeeId: id,
    groupId: id,
    trackerId: id,
    categoryOnly: true,
    counted: true,
    measure: 'expense',
    netPeriod: 'month',
    trashed: true,
    isPlanned: false,
    type: 'expense',
    from: '2026-01-01',
    to: '2026-01-31',
    minAmount: '1',
    maxAmount: '2.50',
  },
};

describe('appPath', () => {
  it.each(Object.keys(pages))('keeps the page %s', (to) => {
    expect(appPath(to)).toBe(to);
  });

  it.each(Object.entries(pages).filter(([, search]) => Object.keys(search).length > 0))(
    'keeps the search parameters of %s',
    (to, search) => {
      const query = new URLSearchParams(Object.entries(search).map(([key, value]) => [key, String(value)]));
      expect(appPath(`${to}?${query}`)).toBe(`${to}?${query}`);
    },
  );
});

describe('safeRedirectPath', () => {
  it.each([
    ['/transactions?accountId=1', '/transactions?accountId=1'],
    ['//evil.com', '/accounts'],
    ['https://evil.com', '/accounts'],
    ['/\\evil.com', '/accounts'],
    [undefined, '/accounts'],
  ])('%s', (input, expected) => expect(safeRedirectPath(input)).toBe(expected));
});

describe('parseAliases', () => {
  it('splits on commas and newlines, trims, and drops blanks and repeats', () => {
    expect(parseAliases('A, B\n C ,,A')).toEqual(['A', 'B', 'C']);
    expect(parseAliases('  ')).toEqual([]);
  });
});

describe('months', () => {
  it('shifts across year boundaries in both directions', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-05', 0)).toBe('2026-05');
    expect(shiftMonth('2026-05', 14)).toBe('2027-07');
  });

  it('names a month in UTC', () => {
    expect(monthLabel('2026-01')).toBe('January 2026');
  });
});

describe('bars', () => {
  it('gives whole percents of the largest amount, ignoring the sign', () => {
    expect(barPercent('50.5', '101')).toBe(50);
    expect(barPercent('-25', '100')).toBe(25);
    expect(barPercent('0.1', '0.3')).toBe(33);
    expect(barPercent('200', '100')).toBe(100);
  });

  it('is zero without a positive maximum', () => {
    expect(barPercent('5', '0')).toBe(0);
  });

  it('finds the largest decimal string without float error', () => {
    expect(largest(['0.1', '0.30000000000000004', '0.3'])).toBe('0.30000000000000004');
    expect(largest([])).toBe('0');
  });
});

describe('splitRemainder', () => {
  it('subtracts the typed amounts exactly and ignores blank or invalid entries', () => {
    expect(splitRemainder('10', ['4.1', '5.8'])).toBe('0.1');
    expect(splitRemainder('10', ['', 'abc', '10'])).toBe('0');
    expect(splitRemainder('10', ['12'])).toBe('-2');
  });
});

describe('toSlices', () => {
  const row = (n: number, amount: string) => ({ key: `c${n}`, label: `Category ${n}`, amount });

  it('gives each category its share of the total with one decimal', () => {
    const slices = toSlices([row(1, '200'), row(2, '100')]);
    expect(slices.map((s) => s.percent)).toEqual([66.7, 33.3]);
    expect(slices.map((s) => s.series)).toEqual([0, 1]);
  });

  it('groups the seventh and later categories into "Other"', () => {
    const slices = toSlices(Array.from({ length: 9 }, (_, i) => row(i, '10')));
    expect(slices).toHaveLength(7);
    expect(slices[6]).toMatchObject({ label: 'Other', amount: '30', series: null });
  });

  it('has no slices without spending', () => {
    expect(toSlices([])).toEqual([]);
  });
});

describe('upcomingOccurrences', () => {
  const rule = (over: Partial<RecurringPaymentDto>): RecurringPaymentDto => ({
    id: 'r',
    name: 'Rent',
    accountId: 'a',
    categoryId: null,
    type: 'expense',
    amount: '10',
    refAmount: '10',
    note: null,
    unit: 'month',
    interval: 1,
    startDate: '2026-01-31',
    endDate: null,
    nextDate: '2026-01-31',
    autoRecord: false,
    status: 'active',
    paymentCount: 0,
    variableAmount: false,
    currencyCode: 'USD',
    occurrenceTotal: null,
    kind: 'subscription',
    ...over,
  });

  it('adds days across month ends', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-02', 30)).toBe('2027-01-01');
  });

  it('lists occurrences up to the horizon by date, keeping the day of the month', () => {
    const list = upcomingOccurrences(
      [rule({}), rule({ id: 'w', name: 'Gym', unit: 'week', startDate: '2026-02-02', nextDate: '2026-02-02' })],
      '2026-01-31',
      '2026-02-28',
    );
    expect(list.map((o) => `${o.date} ${o.rule.name}`)).toEqual([
      '2026-01-31 Rent',
      '2026-02-02 Gym',
      '2026-02-09 Gym',
      '2026-02-16 Gym',
      '2026-02-23 Gym',
      '2026-02-28 Rent',
    ]);
  });

  it('marks overdue ones, stops at the end date and skips paused and ended rules', () => {
    const list = upcomingOccurrences(
      [
        rule({ nextDate: '2026-01-31', endDate: '2026-03-31' }),
        rule({ id: 'p', status: 'paused' }),
        rule({ id: 'e', nextDate: null }),
      ],
      '2026-02-10',
      '2026-12-31',
    );
    expect(list.map((o) => [o.date, o.overdue])).toEqual([
      ['2026-01-31', true],
      ['2026-02-28', false],
      ['2026-03-31', false],
    ]);
  });

  it('marks none overdue while the local date is unknown', () => {
    const list = upcomingOccurrences([rule({ nextDate: '2026-01-31' })], null, '2026-02-28');
    expect(list.map((o) => [o.date, o.overdue])).toEqual([
      ['2026-01-31', false],
      ['2026-02-28', false],
    ]);
  });
});

describe('isOverdue', () => {
  const rule = (over: Partial<RecurringPaymentDto>): RecurringPaymentDto => ({
    id: 'r',
    name: 'Rent',
    accountId: 'a',
    categoryId: null,
    type: 'expense',
    amount: '10',
    refAmount: '10',
    note: null,
    unit: 'month',
    interval: 1,
    startDate: '2026-06-14',
    endDate: null,
    nextDate: '2026-06-14',
    autoRecord: false,
    status: 'active',
    paymentCount: 0,
    variableAmount: false,
    currencyCode: 'USD',
    occurrenceTotal: null,
    kind: 'subscription',
    ...over,
  });

  it("counts from the user's local date, so a payment due on the local today is not overdue", () => {
    // 01:00 UTC on 15 June is still 14 June in Los Angeles.
    expect(isOverdue(rule({}), '2026-06-14')).toBe(false);
    expect(isOverdue(rule({}), '2026-06-15')).toBe(true);
    expect(isOverdue(rule({ nextDate: '2026-06-13' }), '2026-06-14')).toBe(true);
  });

  it('is false while the local date is unknown, for paused rules and for ended ones', () => {
    expect(isOverdue(rule({ nextDate: '2026-01-01' }), null)).toBe(false);
    expect(isOverdue(rule({ nextDate: '2026-01-01', status: 'paused' }), '2026-06-14')).toBe(false);
    expect(isOverdue(rule({ nextDate: null }), '2026-06-14')).toBe(false);
  });
});

describe('overdueBefore', () => {
  it("is the user's local date once it is known", () => {
    expect(overdueBefore('2026-06-14', '2026-06-15')).toBe('2026-06-14');
  });

  it('is the day before the load day while the local date is unknown, and null without either', () => {
    expect(overdueBefore(null, '2026-03-01')).toBe('2026-02-28');
    expect(overdueBefore(null, undefined)).toBeNull();
  });
});

describe('cn', () => {
  it('treats text-caption as a font size, so it survives next to a text colour', () => {
    expect(cn('text-caption text-muted-foreground')).toBe('text-caption text-muted-foreground');
    expect(cn('@max-3xl:text-caption @max-3xl:text-muted-foreground')).toBe(
      '@max-3xl:text-caption @max-3xl:text-muted-foreground',
    );
    expect(cn('text-sm', 'text-caption')).toBe('text-caption');
  });
});

describe('moneyWidthEm', () => {
  it('budgets the text Money would print, sign and code included', () => {
    // "USD 1,234.56": 12 characters at 0.6em is more than its glyphs' own budget (6 digits at 0.65, 3 separators at 0.3).
    expect(moneyWidthEm('1234.56', 'USD')).toBeCloseTo(7.2, 5);
    expect(moneyWidthEm('1234.56', 'USD', { flow: 'in' })).toBeCloseTo(7.8, 5);
    expect(moneyWidthEm('1234.56', 'USD', { code: false })).toBeCloseTo(4.8, 5);
    // A long run of exact decimals is budgeted by its digits: 20 digits at 0.65, the space and the point at 0.3.
    expect(moneyWidthEm('1.1234567890123456789', 'USD', { exact: true })).toBeCloseTo(
      0.6 * 3 + 0.3 + 0.3 + 20 * 0.65,
      5,
    );
  });
});
