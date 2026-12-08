import { count, eq, isNotNull, lt } from 'drizzle-orm';

import { isDemoUser } from '@mt/auth';
import { schema } from '@mt/db';

import type { Bindings } from '../env';
import { getDb, type Db } from './db';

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

type DemoSwitches = Pick<Bindings, 'DEMO_ENABLED' | 'TURNSTILE_SITE_KEY' | 'TURNSTILE_SECRET_KEY'>;

/**
 * The Turnstile keys of an open demo, or null while the demo is off: `DEMO_ENABLED` (the kill switch) is not exactly
 * `true`, or a key is missing, since no start can be checked without both (ADR-0011).
 */
export function demoKeys(env: DemoSwitches): { siteKey: string; secretKey: string } | null {
  const { DEMO_ENABLED, TURNSTILE_SITE_KEY: siteKey, TURNSTILE_SECRET_KEY: secretKey } = env;
  return DEMO_ENABLED === 'true' && siteKey && secretKey ? { siteKey, secretKey } : null;
}

export const demoEnabled = (env: DemoSwitches): boolean => demoKeys(env) !== null;

/** A numeric limit from a var: its value when it is a positive whole number, else the fallback. */
export function positiveWholeOr(value: string | undefined, fallback: number): number {
  const configured = Number(value);
  return Number.isInteger(configured) && configured > 0 ? configured : fallback;
}

/** The cap of live demos: `DEMO_MAX_LIVE`, else the default. */
export const maxLiveDemos = (env: Pick<Bindings, 'DEMO_MAX_LIVE'>): number =>
  positiveWholeOr(env.DEMO_MAX_LIVE, DEFAULT_MAX_LIVE_DEMOS);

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

type DemoEvent =
  | 'started'
  | 'removed'
  | 'swept'
  | 'refused'
  | 'rate_limited'
  | 'challenge_failed'
  | 'challenge_unavailable'
  | 'demo_address_daily_limit'
  | 'demo_daily_limit';

/** One JSON line per event of a demo account, with the user id and never the email or the visitor's address. */
export function logDemo(event: DemoEvent, userId?: string) {
  console.log(JSON.stringify({ msg: 'demo', event, ...(userId === undefined ? {} : { userId }) }));
}

/** A demo whose alarm should have removed it an hour ago is taken to have lost it. */
export const SWEEP_GRACE_MS = 60 * 60 * 1000;

/**
 * Cron entry point and backstop of the alarm: removes the demo accounts that expired more than an hour ago, one at a
 * time, through their own `LedgerDO`. A failure is logged and the next account still goes. Returns how many it removed.
 */
export async function sweepExpiredDemos(env: Bindings, now = new Date()): Promise<number> {
  const u = schema.user;
  const expired = await getDb(env.DB)
    .select({ id: u.id, email: u.email })
    .from(u)
    .where(lt(u.demoExpiresAt, new Date(now.getTime() - SWEEP_GRACE_MS)))
    .orderBy(u.demoExpiresAt);
  let removed = 0;
  for (const { id, email } of expired) {
    try {
      await env.LEDGER.getByName(id).deleteAccount(email);
      logDemo('swept', id);
      removed++;
    } catch (error) {
      console.error('demo sweep failed', id, error);
    }
  }
  return removed;
}

/** Whether the user is a demo account, the only kind that sees the fixture exchange rates (ADR-0007). */
export async function isDemoUserId(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ demoExpiresAt: schema.user.demoExpiresAt })
    .from(schema.user)
    .where(eq(schema.user.id, userId));
  return row !== undefined && isDemoUser(row);
}
