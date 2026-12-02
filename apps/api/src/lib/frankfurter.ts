import { PIVOT_CODE, type RateInput } from './rates';

/** Frankfurter republishes the European Central Bank's daily reference rates; no API key is needed. */
export const FRANKFURTER_URL = 'https://api.frankfurter.dev/v1/latest?base=EUR';
export const PROVIDER = 'frankfurter';

interface FrankfurterResponse {
  base: string;
  date: string;
  rates: Record<string, number>;
}

/**
 * Fetches the latest ECB rates and keeps only the currencies the app knows about.
 * Rates arrive as JSON numbers; ECB publishes at most 5 significant digits, so the shortest decimal form of the
 * double is the published value and no digit is invented.
 */
export async function fetchLatestRates(
  known: ReadonlySet<string>,
  fetcher: typeof fetch = fetch,
): Promise<RateInput[]> {
  const res = await fetcher(FRANKFURTER_URL);
  if (!res.ok) throw new Error(`frankfurter answered ${res.status}`);
  const body = (await res.json()) as FrankfurterResponse;
  if (body.base !== PIVOT_CODE || !/^\d{4}-\d{2}-\d{2}$/.test(body.date))
    throw new Error('unexpected frankfurter payload');
  return Object.entries(body.rates)
    .filter(([code, rate]) => known.has(code) && Number.isFinite(rate) && rate > 0)
    .map(([quoteCode, rate]) => ({ baseCode: PIVOT_CODE, quoteCode, date: body.date, rate: String(rate) }));
}
