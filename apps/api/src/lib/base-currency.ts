import type { BaseCurrencyChangeDto } from '@mt/shared';

/** The `LedgerDO` storage key of the user's newest base currency change. */
export const CHANGE_KEY = 'baseCurrencyChange';

/** Accounts one alarm run converts before it sets the alarm again. */
export const ACCOUNTS_PER_RUN = 25;

/** Waits before the retries of a failing account, in order; one more failure after the last one fails the change. */
export const STEP_BACKOFF_MS = [2_000, 4_000, 8_000, 16_000, 32_000] as const;

export interface ChangeBaseCurrencyInput {
  baseCurrencyCode: string;
  /** Deletes every budget amount with the change; without it a change to another currency is refused while one exists. */
  clearBudgetAmounts?: boolean;
}

/** The outcome is a result, not an error, because the cause of a failure does not survive the RPC boundary. */
export type ChangeBaseCurrencyResult =
  | { ok: true; status: BaseCurrencyChangeDto }
  | { ok: false; error: 'base_currency_locked_by_budget'; count: number };

/** The change as `LedgerDO` stores it. The code and `startedAt` together identify the change. */
export interface ChangeRecord {
  baseCurrencyCode: string;
  startedAt: string;
  state: BaseCurrencyChangeDto['state'];
  /** The user's accounts when the change started, ordered by id; fixed for the change. */
  accountIds: string[];
  /** Also the index of the next account. */
  accountsDone: number;
  skipped: number;
  /** Failed tries of the next account; 0 after a success. */
  attempts: number;
  error?: BaseCurrencyChangeDto['error'];
}

/** The identity of a change: what a step carries so it can tell that the record is still the change it belongs to. */
export type ChangeId = Pick<ChangeRecord, 'baseCurrencyCode' | 'startedAt'>;

export const idOf = ({ baseCurrencyCode, startedAt }: ChangeRecord): ChangeId => ({ baseCurrencyCode, startedAt });

export function statusOf(record: ChangeRecord): BaseCurrencyChangeDto {
  return {
    state: record.state,
    baseCurrencyCode: record.baseCurrencyCode,
    startedAt: record.startedAt,
    accountsDone: record.accountsDone,
    accountsTotal: record.accountIds.length,
    skipped: record.skipped,
    ...(record.error ? { error: record.error } : {}),
  };
}

/** A change for `baseCurrencyCode` that starts now; it is `done` at once when there is no account to convert. */
export function newChange(baseCurrencyCode: string, accountIds: string[], now: Date): ChangeRecord {
  return {
    baseCurrencyCode,
    startedAt: now.toISOString(),
    state: accountIds.length > 0 ? 'running' : 'done',
    accountIds,
    accountsDone: 0,
    skipped: 0,
    attempts: 0,
  };
}

/**
 * Whether saving `baseCurrencyCode` answers the change that exists instead of starting one: the currency is the one
 * saved and the record is for it and is running or done. No record, another currency or a failed change start one.
 */
export function answersExisting(stored: string | null, baseCurrencyCode: string, record: ChangeRecord | undefined) {
  return (
    baseCurrencyCode === stored &&
    record?.baseCurrencyCode === baseCurrencyCode &&
    (record.state === 'running' || record.state === 'done')
  );
}

/** The wait before retry number `attempts` (1-based) of a failing account, or null when the budget is spent. */
export function backoffFor(attempts: number): number | null {
  return STEP_BACKOFF_MS[attempts - 1] ?? null;
}

/** One JSON line per event of a change; the cause only on the two failures, and never the email. */
export function logChange(
  event: 'started' | 'account_failed' | 'failed' | 'done' | 'dropped',
  userId: string,
  record: ChangeRecord,
  cause?: unknown,
) {
  console.log(
    JSON.stringify({
      msg: 'base_currency_change',
      event,
      userId,
      baseCurrencyCode: record.baseCurrencyCode,
      startedAt: record.startedAt,
      accountsDone: record.accountsDone,
      accountsTotal: record.accountIds.length,
      ...(cause === undefined ? {} : { cause: String((cause as { message?: unknown })?.message ?? cause) }),
    }),
  );
}
