/** Contract shared by the API, web and mobile apps. */
export interface HealthResponse {
  status: 'ok';
  service: string;
}

/** Money is always a decimal string (never a JS number); times are ISO 8601 strings. */
export interface AccountDto {
  id: string;
  name: string;
  category: string;
  status: 'active' | 'archived';
  currencyCode: string;
  initialBalance: string;
  currentBalance: string;
  refCurrentBalance: string;
  excludeFromStats: boolean;
}

export interface TransactionDto {
  id: string;
  accountId: string;
  categoryId: string | null;
  currencyCode: string;
  amount: string;
  refAmount: string;
  type: 'income' | 'expense';
  time: string;
  note: string | null;
  isPlanned: boolean;
  /** Both legs of a transfer share it; such rows are changed through `/transfers/:transferId`. */
  transferId: string | null;
}

export interface TransactionPageDto {
  items: TransactionDto[];
  nextCursor: string | null;
}

export interface SessionUserDto {
  id: string;
  name: string;
  email: string;
}

export interface CategoryDto {
  id: string;
  name: string;
  color: string;
  type: 'custom' | 'internal';
  archived: boolean;
  parentId: string | null;
}

/** Optional sign-in methods the API has configured. */
export interface AuthFeaturesDto {
  /** Email is configured: sign-up needs a verified address and passwords can be reset by mail. */
  emailVerification: boolean;
  google: boolean;
  github: boolean;
}

export interface SettingsDto {
  baseCurrencyCode: string | null;
}

export * from './category-tree';
export * from './transaction-filters';
export * from './accounts';
