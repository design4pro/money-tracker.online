import type { Bindings } from '../env';
import { positiveWholeOr } from './demo';

/** Demo starts allowed per UTC day, in total and per address (ADR-0011). */
export const DEFAULT_DAILY_DEMO_LIMIT = 300;
export const DEFAULT_ADDRESS_DAILY_DEMO_LIMIT = 10;

const dailyLimit = (env: Pick<Bindings, 'DEMO_DAILY_LIMIT'>) =>
  positiveWholeOr(env.DEMO_DAILY_LIMIT, DEFAULT_DAILY_DEMO_LIMIT);

const addressDailyLimit = (env: Pick<Bindings, 'DEMO_ADDRESS_DAILY_LIMIT'>) =>
  positiveWholeOr(env.DEMO_ADDRESS_DAILY_LIMIT, DEFAULT_ADDRESS_DAILY_DEMO_LIMIT);

/** The eight 16-bit groups of an IPv6 address, with `::` filled in and a dotted IPv4 tail split into two. */
function ipv6Groups(address: string): number[] {
  const groups = (part: string) =>
    part === ''
      ? []
      : part.split(':').flatMap((group) => {
          if (!group.includes('.')) return [Number.parseInt(group, 16)];
          const [a, b, c, d] = group.split('.').map(Number);
          return [a! * 256 + b!, c! * 256 + d!];
        });
  const [head = '', tail] = address.split('::');
  const front = groups(head);
  if (tail === undefined) return front;
  const back = groups(tail);
  return [...front, ...new Array<number>(8 - front.length - back.length).fill(0), ...back];
}

/**
 * What the demo limits count as one address: an IPv4 address as it is, an IPv6 address as its /64 prefix (one
 * subscriber usually holds a whole /64), an IPv4-mapped IPv6 address as the IPv4 one.
 */
export function demoAddressKey(address: string | undefined): string {
  if (!address) return 'unknown';
  if (!address.includes(':')) return address;
  const groups = ipv6Groups(address);
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    const [high = 0, low = 0] = groups.slice(6);
    return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.');
  }
  const prefix = groups.slice(0, 4).map((group) => group.toString(16));
  return `${prefix.join(':')}::/64`;
}

const utcDay = (now: Date) => now.toISOString().slice(0, 10);

const hmac = async (key: BufferSource, data: string) => {
  const algorithm = { name: 'HMAC', hash: 'SHA-256' };
  const imported = await crypto.subtle.importKey('raw', key, algorithm, false, ['sign']);
  return crypto.subtle.sign(algorithm, imported, new TextEncoder().encode(data));
};

/**
 * What the count table stores instead of an address. The key is derived from the auth secret for one day, so one
 * address cannot be linked across days.
 */
async function addressHash(secret: string, day: string, address: string): Promise<string> {
  const dayKey = await hmac(new TextEncoder().encode(secret), `demo-address:${day}`);
  const digest = new Uint8Array(await hmac(dayKey, address));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const deleteEarlierDays = (db: D1Database, day: string) =>
  db.prepare('DELETE FROM demo_start_count WHERE day < ?').bind(day);

/**
 * Counts a demo start of one address (`demoAddressKey`) against the day's total and that address's share, unless
 * either is used up. One conditional statement checks and adds, so two requests at once cannot both take the last slot.
 */
export async function recordDemoStart(
  env: Pick<Bindings, 'DB' | 'BETTER_AUTH_SECRET' | 'DEMO_DAILY_LIMIT' | 'DEMO_ADDRESS_DAILY_LIMIT'>,
  address: string | undefined,
  now: Date,
): Promise<'recorded' | 'address_limit' | 'daily_limit'> {
  const day = utcDay(now);
  const hash = await addressHash(env.BETTER_AUTH_SECRET, day, demoAddressKey(address));
  const perAddress = addressDailyLimit(env);
  const [, added] = await env.DB.batch([
    deleteEarlierDays(env.DB, day),
    env.DB.prepare(
      `INSERT INTO demo_start_count (day, address_hash, starts)
       SELECT ?1, ?2, 1
       WHERE (SELECT COALESCE(SUM(starts), 0) FROM demo_start_count WHERE day = ?1) < ?3
         AND COALESCE((SELECT starts FROM demo_start_count WHERE day = ?1 AND address_hash = ?2), 0) < ?4
       ON CONFLICT (day, address_hash) DO UPDATE SET starts = starts + 1
       RETURNING starts`,
    ).bind(day, hash, dailyLimit(env), perAddress),
  ]);
  if (added!.results.length > 0) return 'recorded';

  const used = await env.DB.prepare('SELECT starts FROM demo_start_count WHERE day = ? AND address_hash = ?')
    .bind(day, hash)
    .first<number>('starts');
  return (used ?? 0) >= perAddress ? 'address_limit' : 'daily_limit';
}

/**
 * Cron entry point: deletes the counts of earlier days. Every demo start does the same, so this covers a day on which
 * none follows. Returns how many rows it deleted.
 */
export async function deleteEarlierDemoStartCounts(env: Pick<Bindings, 'DB'>, now: Date): Promise<number> {
  const { meta } = await deleteEarlierDays(env.DB, utcDay(now)).run();
  return meta.changes;
}
