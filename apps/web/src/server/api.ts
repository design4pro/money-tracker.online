import { createServerFn } from '@tanstack/react-start';
import { getRequestHeaders } from '@tanstack/react-start/server';
import { env } from 'cloudflare:workers';

import { transactionQuery } from '@mt/shared';
import type {
  AccountDto,
  AuthFeaturesDto,
  CategoryDto,
  SessionUserDto,
  SettingsDto,
  TransactionFilters,
  TransactionPageDto,
} from '@mt/shared';

/** The host is irrelevant for a service binding; it only has to be a valid URL. */
const API_ORIGIN = 'https://api.internal';

/** Calls the API Worker on behalf of the signed-in visitor by forwarding their cookie. */
async function apiGet<T>(path: string): Promise<{ status: number; data: T | null }> {
  const cookie = getRequestHeaders().get('cookie');
  const res = await env.API.fetch(`${API_ORIGIN}${path}`, { headers: cookie ? { cookie } : {} });
  return { status: res.status, data: res.ok ? ((await res.json()) as T) : null };
}

export const getSessionFn = createServerFn({ method: 'GET' }).handler(async (): Promise<SessionUserDto | null> => {
  const { data } = await apiGet<{ user: SessionUserDto } | null>('/api/auth/get-session');
  return data?.user ?? null;
});

export const listAccountsFn = createServerFn({ method: 'GET' }).handler(async (): Promise<AccountDto[]> => {
  const { data } = await apiGet<AccountDto[]>('/api/accounts');
  return data ?? [];
});

export const listCurrenciesFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<{ code: string; name: string }[]> => {
    const { data } = await apiGet<{ code: string; name: string }[]>('/api/currencies');
    return data ?? [];
  },
);

export const listCategoriesFn = createServerFn({ method: 'GET' }).handler(async (): Promise<CategoryDto[]> => {
  const { data } = await apiGet<CategoryDto[]>('/api/categories');
  return data ?? [];
});

/** Public: tells the sign-in screen which optional sign-in methods the API has configured. */
export const getAuthFeaturesFn = createServerFn({ method: 'GET' }).handler(async (): Promise<AuthFeaturesDto> => {
  const { data } = await apiGet<AuthFeaturesDto>('/api/auth-features');
  return data ?? { emailVerification: false, google: false, github: false };
});

export const getSettingsFn = createServerFn({ method: 'GET' }).handler(async (): Promise<SettingsDto> => {
  const { data } = await apiGet<SettingsDto>('/api/settings');
  return data ?? { baseCurrencyCode: null };
});

export const listTransactionsFn = createServerFn({ method: 'GET' })
  .validator((input: TransactionFilters & { cursor?: string }) => input)
  .handler(async ({ data: input }): Promise<TransactionPageDto> => {
    const { cursor, ...filters } = input;
    const { data } = await apiGet<TransactionPageDto>(`/api/transactions?${transactionQuery(filters, { cursor })}`);
    return data ?? { items: [], nextCursor: null };
  });
