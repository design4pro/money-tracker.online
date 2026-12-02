import type { AccountDto, SettingsDto } from '@mt/shared';

/**
 * Currencies to offer when creating an account. Without a chosen list every currency is offered; with one, the
 * chosen ones plus the base currency and the currencies of existing accounts, so nothing in use disappears.
 */
export function offeredCurrencies<T extends { code: string }>(
  all: T[],
  settings: Pick<SettingsDto, 'baseCurrencyCode' | 'currencyCodes'>,
  accounts: Pick<AccountDto, 'currencyCode'>[],
): T[] {
  if (settings.currencyCodes.length === 0) return all;
  const offered = new Set([
    ...settings.currencyCodes,
    ...(settings.baseCurrencyCode ? [settings.baseCurrencyCode] : []),
    ...accounts.map((a) => a.currencyCode),
  ]);
  return all.filter((currency) => offered.has(currency.code));
}
