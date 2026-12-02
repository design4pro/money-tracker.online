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
  tagIds: string[];
  payeeId: string | null;
}

export interface TagDto {
  id: string;
  name: string;
  color: string;
  /** Number of transactions that carry the tag. */
  usage: number;
}

export interface PayeeDto {
  id: string;
  name: string;
  aliases: string[];
  /** Number of transactions that name the payee. */
  usage: number;
}

export interface BudgetLineDto {
  id: string;
  name: string;
  categoryIds: string[];
  /** Decimal strings in the base currency. `spent` is expenses minus refunds (income) in the line's categories. */
  assigned: string;
  spent: string;
  remaining: string;
}

export interface BudgetDto {
  month: string;
  currencyCode: string | null;
  lines: BudgetLineDto[];
  /** Spending in categories that no line claims. */
  unbudgeted: string;
  totals: { assigned: string; spent: string; remaining: string };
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

export interface SettingsDto {
  baseCurrencyCode: string | null;
  /** Currencies the user works with; empty means every currency is offered. */
  currencyCodes: string[];
}

export * from './category-tree';
export * from './transaction-filters';
export * from './accounts';
export * from './budgets';
