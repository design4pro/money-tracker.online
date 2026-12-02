import { describe, expect, it } from 'vitest';

import { offeredCurrencies } from '../src/lib/currencies';

const all = ['USD', 'EUR', 'PLN', 'JPY'].map((code) => ({ code }));
const codes = (list: { code: string }[]) => list.map((c) => c.code);

describe('offeredCurrencies', () => {
  it('offers everything when the user chose nothing', () => {
    expect(offeredCurrencies(all, { baseCurrencyCode: null, currencyCodes: [] }, [])).toEqual(all);
  });

  it('keeps the chosen currencies, the base currency and those of existing accounts', () => {
    const result = offeredCurrencies(all, { baseCurrencyCode: 'PLN', currencyCodes: ['USD'] }, [
      { currencyCode: 'JPY' },
    ]);
    expect(codes(result)).toEqual(['USD', 'PLN', 'JPY']);
  });
});
