import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const tag = async (name: string, client = alice) => {
  const res = await client.json<{ id: string }>('/api/tags', { body: { name } });
  expect(res.status).toBe(201);
  return res.body.id;
};

const create = (body: Record<string, unknown> = {}, client = alice) =>
  client.json<any>('/api/categories', { body: { name: 'Fuel', color: '#112233', ...body } });

const patch = (id: string, body: Record<string, unknown>, client = alice) =>
  client.json<any>(`/api/categories/${id}`, { method: 'PATCH', body });

const categories = async (client = alice) => (await client.json<any[]>('/api/categories')).body;

const category = async (id: string) => (await categories()).find((row) => row.id === id);

const defaultsOf = async (id: string) => (await category(id)).defaultTagIds;

describe('category default tags', () => {
  it('stores the tags of a new category once each and lists them as defaultTagIds', async () => {
    const car = await tag('Car');
    const work = await tag('Work');

    const res = await create({ tagIds: [car, work, car] });

    expect(res.status).toBe(201);
    // Listed in id order, whatever order they were sent in.
    expect(res.body.defaultTagIds).toEqual([car, work].sort());
    expect(await defaultsOf(res.body.id)).toEqual([car, work].sort());
  });

  it('lists no default tags for a category without any', async () => {
    const { body } = await create();

    expect(body.defaultTagIds).toEqual([]);
    expect(await defaultsOf(body.id)).toEqual([]);
    expect((await categories()).every((row) => Array.isArray(row.defaultTagIds))).toBe(true);
  });

  it('replaces the tags on edit, once each, and clears them with []', async () => {
    const car = await tag('Car');
    const work = await tag('Work');
    const { body } = await create({ tagIds: [car] });

    const replaced = await patch(body.id, { tagIds: [work, work] });

    expect(replaced).toMatchObject({ status: 200, body: { id: body.id, name: 'Fuel', defaultTagIds: [work] } });
    expect(await defaultsOf(body.id)).toEqual([work]);

    expect((await patch(body.id, { tagIds: [] })).body.defaultTagIds).toEqual([]);
    expect(await defaultsOf(body.id)).toEqual([]);
  });

  it('keeps the tags when an edit omits tagIds', async () => {
    const car = await tag('Car');
    const { body } = await create({ tagIds: [car] });

    const renamed = await patch(body.id, { name: 'Petrol' });

    expect(renamed.body).toMatchObject({ name: 'Petrol', defaultTagIds: [car] });
    expect(await defaultsOf(body.id)).toEqual([car]);
  });

  it('takes 20 tags and refuses more with 422, changing nothing', async () => {
    const tags: string[] = [];
    for (let i = 0; i < 21; i++) tags.push(await tag(`Tag ${i}`));
    const twenty = tags.slice(0, 20);
    const { status, body } = await create({ tagIds: twenty });
    expect(status).toBe(201);
    const before = await categories();

    expect((await create({ name: 'Too many', tagIds: tags })).status).toBe(422);
    expect((await patch(body.id, { name: 'Too many', tagIds: tags })).status).toBe(422);

    expect(await categories()).toEqual(before);
    expect(await defaultsOf(body.id)).toHaveLength(20);
  });

  it.each([
    ['an unknown tag', async () => 'nope'],
    ['another user’s tag', () => tag('Bob’s', bob)],
  ])('answers 404 for %s, and neither creates nor changes the category', async (_what, foreign) => {
    const car = await tag('Car');
    const bad = await foreign();
    const { body } = await create({ tagIds: [car] });
    const before = await categories();

    expect((await create({ name: 'New', tagIds: [car, bad] })).status).toBe(404);
    expect((await patch(body.id, { name: 'Changed', tagIds: [bad] })).status).toBe(404);

    expect(await categories()).toEqual(before);
  });

  it('answers 404 to another user editing the category, and shows them none of its tags', async () => {
    const car = await tag('Car');
    const { body } = await create({ tagIds: [car] });

    expect((await patch(body.id, { tagIds: [] }, bob)).status).toBe(404);

    expect(await defaultsOf(body.id)).toEqual([car]);
    expect((await categories(bob)).flatMap((row) => row.defaultTagIds)).toEqual([]);
  });
});

describe('a tag deleted while a category is being saved', () => {
  it('is left out of the defaults, and the rest of the edit is saved', async () => {
    const car = await tag('Car');
    const work = await tag('Work');
    const { body } = await create();
    // Stands for a delete that lands between the ownership check and the write.
    await env.DB.exec(
      `CREATE TRIGGER drop_tag_mid_save AFTER UPDATE ON categories BEGIN DELETE FROM tags WHERE id = '${car}'; END`,
    );
    try {
      const res = await patch(body.id, { name: 'Petrol', tagIds: [car, work] });

      expect(res).toMatchObject({ status: 200, body: { name: 'Petrol', defaultTagIds: [work] } });
    } finally {
      await env.DB.exec('DROP TRIGGER drop_tag_mid_save');
    }
  });
});

const rows = async () =>
  (
    await env.DB.prepare('SELECT category_id, tag_id FROM category_tags').all<{ category_id: string; tag_id: string }>()
  ).results.map((row) => [row.category_id, row.tag_id]);

describe('deleting a tag or a category', () => {
  it('drops a deleted tag from every category’s defaults', async () => {
    const car = await tag('Car');
    const work = await tag('Work');
    const fuel = (await create({ tagIds: [car, work] })).body.id;
    const parking = (await create({ name: 'Parking', tagIds: [car] })).body.id;

    expect((await alice.request(`/api/tags/${car}`, { method: 'DELETE' })).status).toBe(204);

    expect(await defaultsOf(fuel)).toEqual([work]);
    expect(await defaultsOf(parking)).toEqual([]);
  });

  it('drops the rows of a deleted category', async () => {
    const car = await tag('Car');
    const fuel = (await create({ tagIds: [car] })).body.id;
    const parking = (await create({ name: 'Parking', tagIds: [car] })).body.id;

    expect((await alice.request(`/api/categories/${fuel}`, { method: 'DELETE' })).status).toBe(204);

    expect(await rows()).toEqual([[parking, car]]);
  });
});

describe('category default tags and the account’s data', () => {
  const backupOf = async (client: Client) => (await (await client.request('/api/export/backup.json')).json()) as any;

  const deleteAlice = async () => {
    const res = await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
    expect(res.status).toBeLessThan(300);
  };

  const restore = async (backup: unknown) => {
    expect((await alice.json('/api/import/backup', { body: backup })).status).toBe(201);
  };

  /** Alice has a category with two default tags, Bob one with one; returns Bob's row. */
  const seed = async () => {
    const fuel = (await create({ tagIds: [await tag('Car'), await tag('Work')] })).body.id;
    const bobTag = await tag('Home', bob);
    const bobCategory = (await create({ tagIds: [bobTag] }, bob)).body.id;
    return { fuel, bobRow: [bobCategory, bobTag] };
  };

  it('are exported with the backup, removed with the account and restored with it', async () => {
    const { fuel, bobRow } = await seed();
    const before = await defaultsOf(fuel);

    const backup = await backupOf(alice);
    expect(backup.data.categoryTags.map((row: any) => [row.categoryId, row.tagId]).sort()).toEqual(
      before.map((tagId: string) => [fuel, tagId]),
    );

    await deleteAlice();
    expect(await rows()).toEqual([bobRow]);

    alice = await signUp('alice@example.com');
    await restore(backup);

    expect(await defaultsOf(fuel)).toEqual(before);
    expect(await rows()).toHaveLength(3);
  });

  it('are none after restoring a backup from before they existed', async () => {
    const { fuel } = await seed();
    const backup = await backupOf(alice);
    delete backup.data.categoryTags;
    await deleteAlice();
    alice = await signUp('alice@example.com');

    await restore(backup);

    expect(await defaultsOf(fuel)).toEqual([]);
  });

  it('skips rows whose category or tag the backup does not have', async () => {
    const { fuel, bobRow } = await seed();
    const backup = await backupOf(alice);
    const [row] = backup.data.categoryTags;
    backup.data.categoryTags.push({ categoryId: bobRow[0], tagId: row.tagId });
    backup.data.categoryTags.push({ categoryId: fuel, tagId: bobRow[1] });
    await deleteAlice();
    alice = await signUp('alice@example.com');

    await restore(backup);

    expect(await defaultsOf(fuel)).toHaveLength(2);
    expect(await rows()).toHaveLength(3);
  });
});
