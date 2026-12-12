import type { BudgetPaceDto } from './budget-pace';
import type { BudgetCarryMode } from './budgets';
import type { ListSummary } from './list-summary';
import type { RecurringKind } from './recurrence';
import type { ReportPart } from './report-list';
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
  /** How far the balance may go below zero, in the account's currency; `'0'` means no limit. */
  creditLimit: string;
  /** `creditLimit` in the base currency at the newest rate, recomputed when the base currency changes. */
  refCreditLimit: string;
  excludeFromStats: boolean;
}

/** One part of a divided transaction; the amounts of its parts add up to the transaction's amount. */
export interface SplitDto {
  id: string;
  categoryId: string | null;
  amount: string;
  note: string | null;
}

/** A currency money can be in, as `GET /currencies` lists it. */
export interface CurrencyDto {
  code: string;
  name: string;
  /** Number of fractional digits money in this currency is rounded to. */
  decimals: number;
}

export interface TransactionDto {
  id: string;
  accountId: string;
  categoryId: string | null;
  currencyCode: string;
  amount: string;
  refAmount: string;
  /** What was actually paid, in `originalCurrencyCode`; both null when not recorded. Changes no balance or statistic. */
  originalAmount: string | null;
  originalCurrencyCode: string | null;
  type: 'income' | 'expense';
  time: string;
  note: string | null;
  isPlanned: boolean;
  /** The row moves the balance but is left out of statistics. */
  excludeFromStats: boolean;
  /** Both legs of a transfer share it; such rows are changed through `/transfers/:transferId`. */
  transferId: string | null;
  /** On a transfer leg, the currency of the other leg; null on other transactions. Sent by the transaction list. */
  transferCurrencyCode: string | null;
  tagIds: string[];
  payeeId: string | null;
  /** Set together with `occurrenceDate` on the transaction that pays a recurring payment's occurrence. */
  recurringId: string | null;
  /** The day of that occurrence, `YYYY-MM-DD`. */
  occurrenceDate: string | null;
  /** Empty unless the transaction is divided between categories. */
  splits: SplitDto[];
  /** The transaction group the row belongs to, if any. */
  groupId: string | null;
  /** What the row's refund links make it; null without links. */
  refund: RefundMarkDto | null;
  /** Only in a list under a report figure (`measure`): what the row adds to it. */
  reportParts?: ReportPart[];
}

/** A refund gives money back to another transaction; a refunded transaction got some back. */
export interface RefundMarkDto {
  role: 'refund' | 'refunded';
  /** On a refunded transaction: the sum of the shares in its own currency; a whole link counts as the refund's amount. */
  refundedAmount?: string;
}

/** One transaction (`refundId`) gives back all or part of another (`originalId`). */
export interface RefundLinkDto {
  id: string;
  originalId: string;
  refundId: string;
  /** The share, in the refund's currency; null is the whole refund. */
  amount: string | null;
}

/** A refund link as seen from one of its transactions. */
export interface TransactionRefundLinkDto extends RefundLinkDto {
  /** What the link gives back, in the refund's currency: `amount`, or the refund's amount for a whole link. */
  share: string;
  /** The transaction on the other side of the link. */
  counterpart: Pick<TransactionDto, 'id' | 'time' | 'accountId' | 'amount' | 'currencyCode' | 'note'>;
}

/** A named set of transactions; its figures cover the members that are not in the trash. */
export interface TransactionGroupDto {
  id: string;
  name: string;
  note: string | null;
  createdAt: string;
  /** Time of the oldest and the newest live member, ISO 8601; null when no member is live. */
  dateFrom: string | null;
  dateTo: string | null;
  /** The List summary of the live members: what the totals line of `/transactions?groupId=` shows. */
  summary: ListSummary;
}

/** A tracker with the figures of its members, in the base currency. */
export interface TrackerDto {
  id: string;
  name: string;
  autoAdd: boolean;
  categoryIds: string[];
  /** `YYYY-MM-DD`, UTC days, both ends inclusive; null is open. */
  startDate: string | null;
  endDate: string | null;
  /** In its own currency; converted at the latest rate for `usedPercent` and `left`. */
  limit: { amount: string; currencyCode: string } | null;
  archived: boolean;
  /** Members outside the trash: what `/transactions?trackerId=` lists. */
  count: number;
  /** Decimal strings in the base currency over the counted members (no planned, excluded or transfer rows). */
  expenses: string;
  income: string;
  /** Expenses minus income; negative when income is larger. */
  spent: string;
  /** Spent as a percentage of the limit, half up to one decimal; null without a limit or a rate. */
  usedPercent: number | null;
  /** The converted limit minus spent (not below 0), signed; null without a limit or a rate. */
  left: string | null;
  over: boolean;
  /** The limit's currency differs from the base currency and no stored rate converts it. */
  rateMissing: boolean;
  /** Null while the user has no base currency; the limit then counts as entered. */
  baseCurrencyCode: string | null;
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

/** A name on the user's list of names CSV import never turns into a payee. */
export interface IgnoredPayeeNameDto {
  id: string;
  name: string;
  createdAt: string;
}

export interface BudgetLineDto {
  id: string;
  name: string;
  categoryIds: string[];
  /** What of a month's leftover moves on: nothing, a surplus only (`floor`), or a surplus and an overspend. */
  carry: BudgetCarryMode;
  /** The line's group; `null` when ungrouped. */
  groupId: string | null;
  /** The line's note for the month; `null` when there is none. */
  note: string | null;
  /**
   * Decimal strings in the base currency. `spent` is expenses minus refunds (income) in the line's categories;
   * `remaining` is `assigned` plus `carriedIn` minus `spent`.
   */
  assigned: string;
  carriedIn: string;
  spent: string;
  remaining: string;
}

export interface BudgetTotalsDto {
  assigned: string;
  carriedIn: string;
  spent: string;
  remaining: string;
}

export interface BudgetGroupDto {
  id: string;
  name: string;
  /** The sums of the group's lines. */
  totals: BudgetTotalsDto;
}

export interface BudgetDto {
  month: string;
  currencyCode: string | null;
  lines: BudgetLineDto[];
  /** Groups in creation order; ungrouped lines (`groupId` null) are not in any of them. */
  groups: BudgetGroupDto[];
  /** The month's note; `null` when there is none. */
  note: string | null;
  pace: BudgetPaceDto;
  /** Spending in categories that no line claims. */
  unbudgeted: string;
  totals: BudgetTotalsDto;
}

export interface GoalAccountDto {
  accountId: string;
  /** Exactly one of `sharePercent` and `fixedAmount` is set. */
  sharePercent: string | null;
  fixedAmount: string | null;
  /** What the account currently backs for this goal, in the goal's currency (converted at the latest stored rate). */
  backed: string;
  /** The account is in another currency and no exchange rate is stored yet, so it counts as zero for now. */
  rateMissing: boolean;
}

export interface GoalDto {
  id: string;
  name: string;
  currencyCode: string;
  targetAmount: string;
  /** `YYYY-MM-DD` or null. */
  targetDate: string | null;
  status: 'active' | 'paused' | 'archived';
  accounts: GoalAccountDto[];
  backed: string;
  /** Target minus backed, never below zero. */
  remaining: string;
  /** Whole percent of the target, capped at 100. */
  percent: number;
  progress: 'no_accounts' | 'in_progress' | 'reached' | 'overdue';
  /** Remaining divided by the months left until the target date (at least one); null without a date or once reached. */
  monthlyNeeded: string | null;
}

export interface RecurringPaymentDto {
  id: string;
  name: string;
  accountId: string;
  categoryId: string | null;
  type: 'income' | 'expense';
  kind: RecurringKind;
  /** Unsigned decimal in `currencyCode`. An estimate when `variableAmount` is true. */
  amount: string;
  /** The rule's own currency, which can differ from the account's. */
  currencyCode: string;
  /** The real amount differs from one occurrence to the next. Never true for a subscription or with `autoRecord`. */
  variableAmount: boolean;
  /**
   * `amount` in the user's base currency at the newest exchange rate stored on or before the day of the request,
   * rounded to the base currency's decimals. Equal to `amount` without a base currency, null when no rate is stored.
   */
  refAmount: string | null;
  note: string | null;
  unit: 'day' | 'week' | 'month' | 'year';
  interval: number;
  startDate: string;
  endDate: string | null;
  /** The next occurrence not yet recorded or skipped; null once the rule has ended. */
  nextDate: string | null;
  autoRecord: boolean;
  status: 'active' | 'paused';
  /** Transactions not in the trash that were recorded from this rule or matched to it. */
  paymentCount: number;
  /** Occurrences from the start date to the end date (inclusive); null without an end date. */
  occurrenceTotal: number | null;
}

export interface MonthFlowDto {
  month: string;
  /** Decimal strings in the base currency. */
  income: string;
  expense: string;
  net: string;
}

export interface OverviewDto {
  month: string;
  currencyCode: string | null;
  /**
   * Net worth today: the base-currency balance history at the end of today (UTC), summed over the accounts counted
   * in statistics. A real transaction dated later counts from its day.
   */
  netWorth: string;
  totals: MonthFlowDto;
  /** Net spending (expenses minus refunds) per category in the month, largest first; positive amounts only. */
  byCategory: { categoryId: string | null; amount: string }[];
  /** The selected month and the ones before it, oldest first. */
  trend: MonthFlowDto[];
  /** Base-currency net worth at the end of each month of `trend`, from the balance history. */
  netWorthTrend: { month: string; netWorth: string }[];
}

/** The fields of a transaction a CSV column can be assigned to. */
export const CSV_IMPORT_FIELDS = [
  'date',
  'account',
  'type',
  'amount',
  'currency',
  'category',
  'payee',
  'tags',
  'note',
] as const;
export type CsvImportField = (typeof CSV_IMPORT_FIELDS)[number];
/** The fields a file must provide. */
export const CSV_REQUIRED_FIELDS: readonly CsvImportField[] = ['date', 'account', 'type', 'amount'];
/** Field to the header of the column that holds it; a field without a column is absent. */
export type CsvColumnMapping = Partial<Record<CsvImportField, string>>;

/** The answer of the import check: the headers of the file and which column each field was read from. */
export interface ImportColumnsDto {
  headers: string[];
  mapping: CsvColumnMapping;
}

export interface ImportProblemDto {
  /** Spreadsheet row of the file: the header is row 1. */
  row: number;
  message: string;
}

export interface ImportBatchDto {
  id: string;
  createdAt: string;
  rowCount: number;
  /** How many of its transactions are not in the trash. */
  active: number;
}

/** A page of the transfer scan: expenses that have a likely other leg, newest first. */
export interface TransferSuggestionsDto {
  /** How many expenses of the whole scanned range have a match. */
  total: number;
  items: {
    expense: TransactionDto;
    /** The likely other legs, best first; `confidence` is a whole number up to 100. */
    matches: { transaction: TransactionDto; confidence: number }[];
  }[];
}

export interface TransactionPageDto {
  items: TransactionDto[];
  nextCursor: string | null;
}

export interface SessionUserDto {
  id: string;
  name: string;
  email: string;
  /** ISO timestamp at which a demo account is removed; absent or null for a real account. */
  demoExpiresAt?: string | null;
}

/** The longest name a passkey can be stored under. */
export const PASSKEY_NAME_MAX_LENGTH = 100;

/** A passkey of the signed-in user, as Better Auth lists it. */
export interface PasskeyDto {
  id: string;
  name?: string | null;
  createdAt: string;
}

export interface CategoryDto {
  id: string;
  name: string;
  color: string;
  type: 'custom' | 'internal';
  archived: boolean;
  parentId: string | null;
  /** Tags the transaction form ticks when the user picks this category. */
  defaultTagIds?: string[];
}

/** A way a user signs in, as Better Auth's `/list-accounts` returns it. */
export interface SignInAccountDto {
  id: string;
  /** `credential` for the password, else the social provider, such as `google`. */
  providerId: string;
  /** The user's id at the provider. */
  accountId: string;
}

/** One signed-in browser or device, as `/api/auth/session/list` returns it: never with its token or IP address. */
export interface SignInSessionDto {
  id: string;
  /** What the browser called itself when it signed in; empty or `null` when it sent nothing. */
  userAgent: string | null;
  createdAt: string;
  /** The last activity, refreshed at most once a day. */
  updatedAt: string;
  expiresAt: string;
  /** The session that asked. */
  current: boolean;
}

/** A way a user signs in, as Better Auth's `/list-accounts` returns it. */
export interface SignInAccountDto {
  id: string;
  /** `credential` for the password, else the social provider, such as `google`. */
  providerId: string;
  /** The user's id at the provider. */
  accountId: string;
}

/** One signed-in browser or device, as `/api/auth/session/list` returns it: never with its token or IP address. */
export interface SignInSessionDto {
  id: string;
  /** What the browser called itself when it signed in; empty or `null` when it sent nothing. */
  userAgent: string | null;
  createdAt: string;
  /** The last activity, refreshed at most once a day. */
  updatedAt: string;
  expiresAt: string;
  /** The session that asked. */
  current: boolean;
}

/** Optional sign-in methods the API has configured. */
export interface AuthFeaturesDto {
  /** Email is configured: sign-up needs a verified address and passwords can be reset by mail. */
  emailVerification: boolean;
  google: boolean;
  github: boolean;
}

/** Progress of a base currency change; `done` stays until the next change. Revalued one account at a time. */
export interface BaseCurrencyChangeDto {
  state: 'running' | 'failed' | 'done';
  baseCurrencyCode: string;
  /** ISO timestamp; the code and this identify the change. */
  startedAt: string;
  accountsDone: number;
  accountsTotal: number;
  /** Values without an exchange rate, which keep their old base-currency value. */
  skipped: number;
  error?: 'revalue_failed';
}

export interface SettingsDto {
  baseCurrencyCode: string | null;
  /** The newest base currency change, or null when the user has never had one. */
  baseCurrencyChange: BaseCurrencyChangeDto | null;
  /** Currencies the user works with; empty means every currency is offered. */
  currencyCodes: string[];
  /** Whether balances, net worth and credit utilization subtract each account's credit limit (own funds). */
  includeCreditLimitInStats: boolean;
}

export * from './category-tree';
export * from './transaction-filters';
export * from './accounts';
export * from './budget-pace';
export * from './budgets';
export * from './recurrence';
export * from './csv';
export * from './list-summary';
export * from './report-list';
export * from './transfer-suggestions';
export * from './automations';
// Types only: the zod schema lives behind `@mt/shared/transfers`, so the web bundle does not pull in zod.
export type { TransferDto, UpdateTransferBody } from './transfers';
export type {
  CategoryMonthlyDto,
  CategorySpendingDto,
  SpendingByCategoryDto,
  SpendingByCategoryRangeDto,
} from './category-spending';
export type { BalanceHistoryDto } from './balance-history';
export type { OccurrenceActionDto, OccurrenceDto, OccurrencePageDto } from './occurrences';

/** The longest name a user can type, and the longest a new user is stored with. */
export const USER_NAME_MAX_LENGTH = 100;

/**
 * Saved field values that fill the New transaction form; a copy, not linked to any transaction. `amount` is a decimal
 * string in the currency of `accountId` and is null whenever the account is.
 */
export interface TransactionTemplateDto {
  id: string;
  name: string;
  type: 'income' | 'expense';
  accountId: string | null;
  amount: string | null;
  categoryId: string | null;
  payeeId: string | null;
  note: string | null;
  tagIds: string[];
  createdAt: string;
  updatedAt: string;
}
export * from './trackers';
export * from './report-range';
export * from './cash-flow';
export * from './net-worth-history';
export * from './money-flow';
export * from './pivot';
export * from './recurring-candidates';
