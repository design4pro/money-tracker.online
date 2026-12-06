import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { PreferencesDto } from '@mt/shared/preferences';
import { PREFERENCES_MAX_BYTES } from '@mt/shared/preferences';

import { fetchWorker, finishChange, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const read = (client: Client) => client.json<PreferencesDto>('/api/settings/preferences');
const patch = (client: Client, body: unknown) =>
  client.json<PreferencesDto>('/api/settings/preferences', { method: 'PATCH', body });
const rowCount = async () =>
  (await env.DB.prepare('SELECT count(*) AS n FROM user_settings').first<{ n: number }>())!.n;
const stored = async (client: Client) =>
  (
    await env.DB.prepare('SELECT preferences FROM user_settings WHERE user_id = ?')
      .bind(client.userId)
      .first<{ preferences: string }>()
  )?.preferences;

describe('GET /settings/preferences', () => {
  it('answers the defaults for a user without a row and creates no row', async () => {
    const before = await rowCount();
    expect(await read(alice)).toEqual({
      status: 200,
      body: { watchedCategoryIds: null, dashboardLayout: null, fire: null },
    });
    expect(await rowCount()).toBe(before);
  });

  it('is 401 without a session', async () => {
    for (const method of ['GET', 'PATCH']) {
      const res = await fetchWorker('https://api.example.com/api/settings/preferences', { method });
      expect(res.status, method).toBe(401);
    }
  });

  it('reads stored text that is not JSON as the defaults', async () => {
    await patch(alice, { watchedCategoryIds: ['a'] });
    await env.DB.prepare('UPDATE user_settings SET preferences = ? WHERE user_id = ?')
      .bind('not json', alice.userId)
      .run();
    expect((await read(alice)).body).toEqual({ watchedCategoryIds: null, dashboardLayout: null, fire: null });
  });
});

describe('PATCH /settings/preferences', () => {
  const layout = { order: ['cash-flow', 'net-worth'], hidden: ['budget'] };

  it('stores the FIRE assumptions, replaces them whole, then resets them with null', async () => {
    const fire = { withdrawalRatePct: 3.5, targetType: 'lean' };
    expect((await patch(alice, { fire })).body).toEqual({ watchedCategoryIds: null, dashboardLayout: null, fire });
    expect(JSON.parse((await stored(alice))!)).toEqual({ fire });

    const replaced = { birthYear: 1990 };
    expect((await patch(alice, { fire: replaced })).body.fire).toEqual(replaced);

    expect((await patch(alice, { fire: null })).body.fire).toBeNull();
    expect(await stored(alice)).toBe('{}');
  });

  it('answers 422 to FIRE assumptions out of range, with an unknown field or of the wrong type', async () => {
    for (const fire of [{ withdrawalRatePct: 11 }, { targetType: 'barista' }, { spendingOverride: 1 }, [4], 'x']) {
      expect((await patch(alice, { fire })).status, JSON.stringify(fire)).toBe(422);
    }
    expect(await rowCount()).toBe(0);
  });

  it('stores a dashboard layout beside the watchlist, then resets it with null', async () => {
    await patch(alice, { watchedCategoryIds: ['a'] });
    const res = await patch(alice, { dashboardLayout: layout });
    expect(res).toEqual({ status: 200, body: { watchedCategoryIds: ['a'], dashboardLayout: layout, fire: null } });
    expect(JSON.parse((await stored(alice))!)).toEqual({ watchedCategoryIds: ['a'], dashboardLayout: layout });

    const reset = await patch(alice, { dashboardLayout: null });
    expect(reset.body).toEqual({ watchedCategoryIds: ['a'], dashboardLayout: null, fire: null });
    expect(JSON.parse((await stored(alice))!)).toEqual({ watchedCategoryIds: ['a'] });
  });

  it('stores both keys from one patch', async () => {
    const res = await patch(alice, { watchedCategoryIds: ['a'], dashboardLayout: layout });
    expect(res.body).toEqual({ watchedCategoryIds: ['a'], dashboardLayout: layout, fire: null });
  });

  it('answers 422 to a malformed dashboard layout', async () => {
    for (const dashboardLayout of [
      { order: ['a'] },
      { order: ['a'], hidden: [], extra: 1 },
      { order: ['Net Worth'], hidden: [] },
      { order: ['a'.repeat(41)], hidden: [] },
      { order: ['a', 'a'], hidden: [] },
      { order: Array.from({ length: 33 }, (_, i) => `w-${i}`), hidden: [] },
      'text',
    ]) {
      expect((await patch(alice, { dashboardLayout })).status, JSON.stringify(dashboardLayout)).toBe(422);
    }
    expect(await rowCount()).toBe(0);
  });

  it('stores a key and answers the whole document', async () => {
    const res = await patch(alice, { watchedCategoryIds: ['b', 'a'] });
    expect(res).toEqual({ status: 200, body: { watchedCategoryIds: ['b', 'a'], dashboardLayout: null, fire: null } });
    expect((await read(alice)).body).toEqual({ watchedCategoryIds: ['b', 'a'], dashboardLayout: null, fire: null });
    expect(JSON.parse((await stored(alice))!)).toEqual({ watchedCategoryIds: ['b', 'a'] });
  });

  it('keeps an array an array (not a JSON string) in the stored document', async () => {
    await patch(alice, { watchedCategoryIds: ['a'] });
    expect(await stored(alice)).toBe('{"watchedCategoryIds":["a"]}');
  });

  it('replaces the whole value of the key it is sent', async () => {
    await patch(alice, { watchedCategoryIds: ['a', 'b', 'c'] });
    expect((await patch(alice, { watchedCategoryIds: ['z'] })).body).toEqual({
      watchedCategoryIds: ['z'],
      dashboardLayout: null,
      fire: null,
    });
  });

  it('writes nothing for an empty patch and answers the current preferences', async () => {
    const before = await rowCount();
    expect((await patch(alice, {})).body).toEqual({ watchedCategoryIds: null, dashboardLayout: null, fire: null });
    expect(await rowCount()).toBe(before);

    await patch(alice, { watchedCategoryIds: ['a'] });
    expect((await patch(alice, {})).body).toEqual({ watchedCategoryIds: ['a'], dashboardLayout: null, fire: null });
  });

  it('resets a key to its default with null', async () => {
    await patch(alice, { watchedCategoryIds: ['a'] });
    expect((await patch(alice, { watchedCategoryIds: null })).body).toEqual({
      watchedCategoryIds: null,
      dashboardLayout: null,
      fire: null,
    });
    expect(await stored(alice)).toBe('{}');
  });

  it('answers 422 to an empty list, 21 ids, a duplicate, an unknown key and a wrong type', async () => {
    const ids = Array.from({ length: 21 }, (_, i) => `c${i}`);
    for (const body of [
      { watchedCategoryIds: [] },
      { watchedCategoryIds: ids },
      { watchedCategoryIds: ['a', 'a'] },
      { watchedCategoryIds: 'a' },
      { theme: 'dark' },
    ]) {
      expect((await patch(alice, body)).status, JSON.stringify(body)).toBe(422);
    }
    expect(await rowCount()).toBe(0);
  });

  it('answers 422 to a body that is not a JSON object', async () => {
    expect((await patch(alice, 'text')).status).toBe(422);
    expect((await patch(alice, ['a'])).status).toBe(422);
    expect((await patch(alice, null)).status).toBe(422);
  });

  it('treats a request without a body as an empty patch', async () => {
    const res = await alice.request('/api/settings/preferences', { method: 'PATCH' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ watchedCategoryIds: null, dashboardLayout: null, fire: null });
    expect(await rowCount()).toBe(0);
  });

  it('answers 413 to a body over 16 KB, before it is parsed', async () => {
    const res = await patch(alice, { watchedCategoryIds: ['a'], padding: 'x'.repeat(PREFERENCES_MAX_BYTES) });
    expect(res).toEqual({ status: 413, body: { error: 'payload_too_large' } });
    expect(await rowCount()).toBe(0);
  });

  it('heals stored text that is not JSON on the next write', async () => {
    await patch(alice, { watchedCategoryIds: ['a'] });
    await env.DB.prepare('UPDATE user_settings SET preferences = ? WHERE user_id = ?')
      .bind('not json', alice.userId)
      .run();
    expect((await patch(alice, { watchedCategoryIds: ['b'] })).body).toEqual({
      watchedCategoryIds: ['b'],
      dashboardLayout: null,
      fire: null,
    });
    expect(await stored(alice)).toBe('{"watchedCategoryIds":["b"]}');
  });

  it('keeps one user from seeing or touching another', async () => {
    await patch(alice, { watchedCategoryIds: ['a'] });
    expect((await read(bob)).body).toEqual({ watchedCategoryIds: null, dashboardLayout: null, fire: null });
    await patch(bob, { watchedCategoryIds: ['b'] });
    await patch(bob, { watchedCategoryIds: null });
    expect((await read(alice)).body).toEqual({ watchedCategoryIds: ['a'], dashboardLayout: null, fire: null });
  });

  it('leaves the other settings of the row alone, and a base currency change leaves the preferences', async () => {
    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'USD' } });
    await finishChange(alice.userId);
    await alice.json('/api/settings', { method: 'PATCH', body: { includeCreditLimitInStats: true } });

    await patch(alice, { watchedCategoryIds: ['a'] });
    const settings = (await alice.json('/api/settings')).body;
    expect(settings).toMatchObject({ baseCurrencyCode: 'USD', includeCreditLimitInStats: true });

    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'EUR' } });
    await finishChange(alice.userId);
    expect((await alice.json('/api/settings')).body).toMatchObject({ baseCurrencyCode: 'EUR' });
    expect((await read(alice)).body).toEqual({ watchedCategoryIds: ['a'], dashboardLayout: null, fire: null });
  });
});
