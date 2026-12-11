import { createServerFn } from '@tanstack/react-start';
import { getRequestHeaders } from '@tanstack/react-start/server';
import { env } from 'cloudflare:workers';

import { transactionQuery, transactionSummaryQuery } from '@mt/shared';
import type {
  AccountDto,
  AuthFeaturesDto,
  CategoryDto,
  CategoryMonthlyDto,
  SessionUserDto,
  SettingsDto,
  SignInAccountDto,
  SignInSessionDto,
  BudgetDto,
  GoalDto,
  ImportBatchDto,
  BalanceHistoryDto,
  OverviewDto,
  PasskeyDto,
  PayeeDto,
  RecurringPaymentDto,
  SpendingByCategoryDto,
  TagDto,
  TrackerDto,
  ListSummary,
  TransactionFilters,
  TransactionGroupDto,
  TransactionAutomationDto,
  TransactionTemplateDto,
  TransactionPageDto,
} from '@mt/shared';
import type { FireDto } from '@mt/shared/fire';
import { PREFERENCE_DEFAULTS, type PreferencesDto } from '@mt/shared/preferences';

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

/** `null` when the list could not be read, which is not the same as having none. */
export const listPasskeysFn = createServerFn({ method: 'GET' }).handler(async (): Promise<PasskeyDto[] | null> => {
  const { data } = await apiGet<PasskeyDto[]>('/api/auth/passkey/list-user-passkeys');
  return data;
});

/** The user's password and social sign-ins; `null` when they could not be read. */
export const listSignInAccountsFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<SignInAccountDto[] | null> => {
    const { data } = await apiGet<SignInAccountDto[]>('/api/auth/list-accounts');
    return data;
  },
);

/** The browsers and devices the user is signed in on; `null` when they could not be read. */
export const listSignInSessionsFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<SignInSessionDto[] | null> => {
    const { data } = await apiGet<SignInSessionDto[]>('/api/auth/session/list');
    return data;
  },
);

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

/** Public: which optional sign-in methods the API has configured; `null` when that could not be read. */
export const getAuthFeaturesFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<AuthFeaturesDto | null> => {
    const { data } = await apiGet<AuthFeaturesDto>('/api/auth-features');
    return data;
  },
);

/** Public: the Turnstile site key `/demo` renders the check with; `null` while the demo is off. */
export const getDemoSiteKeyFn = createServerFn({ method: 'GET' }).handler(async (): Promise<string | null> => {
  const { data } = await apiGet<{ siteKey: string }>('/api/demo');
  return data?.siteKey ?? null;
});

export const listTagsFn = createServerFn({ method: 'GET' }).handler(async (): Promise<TagDto[]> => {
  const { data } = await apiGet<TagDto[]>('/api/tags');
  return data ?? [];
});

export const listPayeesFn = createServerFn({ method: 'GET' }).handler(async (): Promise<PayeeDto[]> => {
  const { data } = await apiGet<PayeeDto[]>('/api/payees');
  return data ?? [];
});

export const listTransactionTemplatesFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<TransactionTemplateDto[]> => {
    const { data } = await apiGet<TransactionTemplateDto[]>('/api/transaction-templates');
    return data ?? [];
  },
);

/** `null` when the list could not be read, which is not the same as having none. */
export const listTransactionAutomationsFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<TransactionAutomationDto[] | null> => {
    const { data } = await apiGet<TransactionAutomationDto[]>('/api/transaction-automations');
    return data;
  },
);

export const getBudgetFn = createServerFn({ method: 'GET' })
  .validator((input: { month?: string }) => input)
  .handler(async ({ data: input }): Promise<BudgetDto | null> => {
    const { data } = await apiGet<BudgetDto>(`/api/budget${input.month ? `?month=${input.month}` : ''}`);
    return data;
  });

export const listGoalsFn = createServerFn({ method: 'GET' }).handler(async (): Promise<GoalDto[]> => {
  const { data } = await apiGet<GoalDto[]>('/api/goals');
  return data ?? [];
});

export const listRecurringFn = createServerFn({ method: 'GET' }).handler(async (): Promise<RecurringPaymentDto[]> => {
  const { data } = await apiGet<RecurringPaymentDto[]>('/api/recurring');
  return data ?? [];
});

export const getOverviewFn = createServerFn({ method: 'GET' })
  .validator((input: { month?: string; months?: number }) => input)
  .handler(async ({ data: input }): Promise<OverviewDto | null> => {
    const query = new URLSearchParams();
    if (input.month) query.set('month', input.month);
    if (input.months) query.set('months', String(input.months));
    const search = query.toString();
    const { data } = await apiGet<OverviewDto>(`/api/analytics/overview${search ? `?${search}` : ''}`);
    return data;
  });

/** The month's spending per category beside the month before's; null when it could not be loaded. */
export const getSpendingByCategoryFn = createServerFn({ method: 'GET' })
  .validator((input: { month?: string }) => input)
  .handler(async ({ data: input }): Promise<SpendingByCategoryDto | null> => {
    const { data } = await apiGet<SpendingByCategoryDto>(
      `/api/analytics/spending-by-category${input.month ? `?month=${input.month}` : ''}`,
    );
    return data;
  });

/** The watchlist's monthly series, ending at `month`; null when it could not be loaded. */
export const getCategoryMonthlyFn = createServerFn({ method: 'GET' })
  .validator((input: { month?: string; months?: number }) => input)
  .handler(async ({ data: input }): Promise<CategoryMonthlyDto | null> => {
    const query = new URLSearchParams();
    if (input.month) query.set('month', input.month);
    if (input.months) query.set('months', String(input.months));
    const search = query.toString();
    const { data } = await apiGet<CategoryMonthlyDto>(
      `/api/analytics/spending-by-category/monthly${search ? `?${search}` : ''}`,
    );
    return data;
  });

/** The balance per day over a range, one account or all; null when it could not be loaded. */
export const getBalanceHistoryFn = createServerFn({ method: 'GET' })
  .validator((input: { from: string; to: string; accountId?: string }) => input)
  .handler(async ({ data: input }): Promise<BalanceHistoryDto | null> => {
    const query = new URLSearchParams({ from: input.from, to: input.to });
    if (input.accountId) query.set('accountId', input.accountId);
    const { data } = await apiGet<BalanceHistoryDto>(`/api/analytics/balance-history?${query}`);
    return data;
  });

/** The FIRE plan (net worth against the FIRE number); null when it could not be loaded. */
export const getFireFn = createServerFn({ method: 'GET' }).handler(async (): Promise<FireDto | null> => {
  const { data } = await apiGet<FireDto>('/api/analytics/fire');
  return data;
});

export const listImportBatchesFn = createServerFn({ method: 'GET' }).handler(async (): Promise<ImportBatchDto[]> => {
  const { data } = await apiGet<ImportBatchDto[]>('/api/import/batches');
  return data ?? [];
});

export const getSettingsFn = createServerFn({ method: 'GET' }).handler(async (): Promise<SettingsDto> => {
  const { data } = await apiGet<SettingsDto>('/api/settings');
  return (
    data ?? { baseCurrencyCode: null, baseCurrencyChange: null, currencyCodes: [], includeCreditLimitInStats: false }
  );
});

/** The user's preferences; the defaults when the call fails, so a page still shows. */
export const getPreferencesFn = createServerFn({ method: 'GET' }).handler(async (): Promise<PreferencesDto> => {
  const { data } = await apiGet<PreferencesDto>('/api/settings/preferences');
  return data ?? PREFERENCE_DEFAULTS;
});

export const listTransactionsFn = createServerFn({ method: 'GET' })
  .validator((input: TransactionFilters & { cursor?: string }) => input)
  .handler(async ({ data: input }): Promise<TransactionPageDto> => {
    const { cursor, ...filters } = input;
    const { data } = await apiGet<TransactionPageDto>(`/api/transactions?${transactionQuery(filters, { cursor })}`);
    return data ?? { items: [], nextCursor: null };
  });

/** The totals of every transaction the list matches, in the base currency; null when they cannot be read. */
export const getTransactionSummaryFn = createServerFn({ method: 'GET' })
  .validator((input: TransactionFilters) => input)
  .handler(async ({ data: filters }): Promise<ListSummary | null> => {
    const { data } = await apiGet<ListSummary>(`/api/transactions/summary?${transactionSummaryQuery(filters)}`);
    return data ?? null;
  });

/** Every transaction group, newest first; `null` when they cannot be read, which is not the same as having none. */
export const listTransactionGroupsFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<TransactionGroupDto[] | null> => {
    const { data } = await apiGet<TransactionGroupDto[]>('/api/transaction-groups');
    return data;
  },
);

/** Every tracker with its figures, oldest first; `null` when they cannot be read, which is not the same as having none. */
export const listTrackersFn = createServerFn({ method: 'GET' }).handler(async (): Promise<TrackerDto[] | null> => {
  const { data } = await apiGet<TrackerDto[]>('/api/trackers');
  return data;
});
