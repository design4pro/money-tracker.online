import { Hono } from 'hono';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { demoKeys, liveDemoCount, logDemo, maxLiveDemos } from '../lib/demo';
import { demoAddressKey, recordDemoStart } from '../lib/demo-limits';
import { ensureSampleRates } from '../lib/sample-rates';
import { verifyTurnstile } from '../lib/turnstile';
import { authFor, trustedOrigins } from '../middleware/auth';

/** Every demo shows the same sample ledger, so the screenshots and the demo agree. */
const SAMPLE_SEED = 1;

/**
 * Public, before `requireSession`: one click creates a temporary account with sample data, signs the visitor in and
 * answers when it will be removed. `GET` gives the page the Turnstile site key. Both answer 404 while the demo is off
 * (`demoKeys`), so a switched-off demo is not discoverable.
 *
 * The account comes from the demo plugin of Better Auth, which only this route can call; its ledger is filled by the
 * account's own `LedgerDO`, which also removes the account at the expiry (ADR-0007). A failure after the account exists
 * removes it again through the same object, so a failed start leaves nothing behind.
 */
export const demoRoute = new Hono<AppEnv>()
  .get('/demo', (c) => {
    const keys = demoKeys(c.env);
    return keys ? c.json({ siteKey: keys.siteKey }) : c.json({ error: 'not_found' }, 404);
  })
  .post('/demo', async (c) => {
    const keys = demoKeys(c.env);
    if (!keys) return c.json({ error: 'not_found' }, 404);

    // This route creates a session without any credential, so a cross-site form post must not reach it: it would
    // replace the visitor's session cookie. A missing Origin is refused as well.
    const origin = c.req.header('origin');
    if (!origin || !trustedOrigins(c.env).includes(origin)) return c.json({ error: 'forbidden_origin' }, 403);

    const address = c.req.header('cf-connecting-ip');
    const { success } = await c.env.DEMO_LIMITER.limit({ key: demoAddressKey(address) });
    if (!success) {
      logDemo('rate_limited');
      return c.json({ error: 'rate_limited' }, 429);
    }

    // A missing or malformed body is a missing token, refused like a bad one.
    const body = await c.req.json<{ token?: unknown } | null>().catch(() => null);
    const token = typeof body?.token === 'string' ? body.token : '';
    const verdict = token ? await verifyTurnstile({ secret: keys.secretKey, token, remoteip: address }) : 'failed';
    if (verdict === 'failed') {
      logDemo('challenge_failed');
      return c.json({ error: 'challenge_failed' }, 403);
    }
    if (verdict === 'unavailable') {
      logDemo('challenge_unavailable');
      return c.json({ error: 'challenge_unavailable' }, 503);
    }

    const db = getDb(c.env.DB);
    if ((await liveDemoCount(db)) >= maxLiveDemos(c.env)) return c.json({ error: 'demo_capacity' }, 503);

    // The last check. From here the request is a demo start: whatever follows, its slot stays taken (ADR-0011).
    const now = new Date();
    const start = await recordDemoStart(c.env, address, now);
    if (start === 'address_limit') {
      logDemo('demo_address_daily_limit');
      return c.json({ error: 'demo_address_daily_limit' }, 429);
    }
    if (start === 'daily_limit') {
      logDemo('demo_daily_limit');
      return c.json({ error: 'demo_daily_limit' }, 503);
    }

    const today = now.toISOString().slice(0, 10);
    await ensureSampleRates(db, today);

    const { headers, response } = await authFor(c.env).api.startDemo({
      headers: c.req.raw.headers,
      returnHeaders: true,
    });
    const ledger = c.env.LEDGER.getByName(response.userId);
    try {
      const result = await ledger.startDemo({ expiresAt: Date.parse(response.expiresAt), today, seed: SAMPLE_SEED });
      if (!result.ok) throw new Error(`demo seeding failed: ${result.error}`);
    } catch (error) {
      // Logged first: a removal that fails too would be thrown in place of this error.
      console.error('demo seeding failed', response.userId, error);
      await ledger.deleteAccount(response.email);
      throw error;
    }

    logDemo('started', response.userId);
    for (const cookie of headers.getSetCookie()) c.header('set-cookie', cookie, { append: true });
    return c.json({ expiresAt: response.expiresAt });
  });
