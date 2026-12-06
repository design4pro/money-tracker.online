import { count, eq, isNotNull } from 'drizzle-orm';

import { schema } from '@mt/db';

import type { Bindings } from '../env';
import type { Db } from './db';

export { DEMO_LIFETIME_MS } from '@mt/auth';

/** Where the object keeps its demo's expiry, next to the base currency change record (ADR-0007). */
export const DEMO_KEY = 'demo';
export interface DemoRecord {
  /** Epoch milliseconds; the alarm removes the account at this time. */
  expiresAt: number;
}

/** How long the alarm waits before it tries to remove an expired demo again after a failed removal. */
export const DEMO_REMOVAL_RETRY_MS = 30_000;

/** Demo accounts that may exist at once, expired ones the sweep has not removed yet included. */
export const DEFAULT_MAX_LIVE_DEMOS = 500;

/** The kill switch: demos start only when `DEMO_ENABLED` is exactly `true`. */
export const demoEnabled = (env: Pick<Bindings, 'DEMO_ENABLED'>): boolean => env.DEMO_ENABLED === 'true';

/** The cap of live demos: `DEMO_MAX_LIVE` when it is a positive whole number, else the default. */
export function maxLiveDemos(env: Pick<Bindings, 'DEMO_MAX_LIVE'>): number {
  const configured = Number(env.DEMO_MAX_LIVE);
  return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_MAX_LIVE_DEMOS;
}

export async function liveDemoCount(db: Db): Promise<number> {
  const [row] = await db.select({ n: count() }).from(schema.user).where(isNotNull(schema.user.demoExpiresAt));
  return row?.n ?? 0;
}

/**
 * The earlier of the next revalue run and the demo's expiry, ignoring the one that is not set; null when neither is.
 * The object's single alarm is always set to this (ADR-0007).
 */
export function nextAlarmTime(revalueAt: number | null, demoExpiresAt: number | null): number | null {
  const times = [revalueAt, demoExpiresAt].filter((time): time is number => time !== null);
  return times.length > 0 ? Math.min(...times) : null;
}

/** One JSON line per event of a demo account, with the user id and never the email or the visitor's address. */
export function logDemo(event: 'started' | 'removed' | 'swept' | 'refused' | 'rate_limited', userId?: string) {
  console.log(JSON.stringify({ msg: 'demo', event, ...(userId === undefined ? {} : { userId }) }));
}

/** Whether the user is a demo account, the only kind that sees the fixture exchange rates (ADR-0007). */
export async function isDemoUser(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ demoExpiresAt: schema.user.demoExpiresAt })
    .from(schema.user)
    .where(eq(schema.user.id, userId));
  return row?.demoExpiresAt != null;
}
