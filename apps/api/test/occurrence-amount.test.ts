import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { getDb } from '../src/lib/db';
import { expectedOccurrenceAmount } from '../src/lib/occurrence-amount';
import { rateTable, storeRates, type RateInput } from '../src/lib/rates';
import { resetDatabase } from './helpers';

beforeEach(resetDatabase);

/** What 12.50 USD is on `day` in an account of `code`, which has `decimals`, with `quotes` stored. */
async function convert(quotes: RateInput[], { code = 'PLN', decimals = 2, day = '2026-02-10' } = {}) {
  const db = getDb(env.DB);
  await env.DB.prepare("INSERT OR IGNORE INTO currencies (code, name, decimals) VALUES ('KWD', 'Dinar', 3)").run();
  await storeRates(db, 'test', quotes);
  const rates = await rateTable(db, ['USD'], code);
  return expectedOccurrenceAmount({ amount: '12.5', currencyCode: 'USD' }, { code, decimals }, day, rates);
}

const quote = (baseCode: string, quoteCode: string, rate: string, date = '2026-02-10'): RateInput => ({
  baseCode,
  quoteCode,
  rate,
  date,
});

describe('expectedOccurrenceAmount', () => {
  it.each([null, 'PLN'])('is the rule’s amount as it is with the rule currency %j on a PLN account', async (code) => {
    const rates = await rateTable(getDb(env.DB), [], 'PLN');
    const account = { code: 'PLN', decimals: 2 };
    expect(await expectedOccurrenceAmount({ amount: '12.345', currencyCode: code }, account, '2026-02-10', rates)).toBe(
      '12.345',
    );
  });

  it('converts at a stored quote', async () => {
    expect(await convert([quote('USD', 'PLN', '4')])).toBe('50');
  });

  it('converts at the inverse of a quote stored the other way round', async () => {
    expect(await convert([quote('PLN', 'USD', '0.25')])).toBe('50');
  });

  it('converts through EUR', async () => {
    expect(await convert([quote('EUR', 'USD', '1.25'), quote('EUR', 'PLN', '5')])).toBe('50');
  });

  it('is null without a rate on or before the day', async () => {
    expect(await convert([quote('USD', 'PLN', '4', '2026-02-11')])).toBeNull();
  });

  it('takes the newest quote on or before the day, not a later one', async () => {
    const quotes = [
      quote('USD', 'PLN', '3', '2026-02-01'),
      quote('USD', 'PLN', '4', '2026-02-09'),
      quote('USD', 'PLN', '5', '2026-02-11'),
    ];
    expect(await convert(quotes)).toBe('50');
  });

  it.each([
    ['JPY', 0, '150.2', '1878'], // 1877.5, half up
    ['KWD', 3, '0.30708', '3.839'], // 3.8385, half up
  ])('rounds half up to the decimals of %s', async (code, decimals, rate, expected) => {
    expect(await convert([quote('USD', code, rate)], { code, decimals })).toBe(expected);
  });
});
