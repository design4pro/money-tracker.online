import { describe, expect, it } from 'vitest';
import { loadLegalPage, type GetEntry } from '~/lib/site-content';

const body = [
  { _type: 'block', _key: 'k0', style: 'normal', children: [{ _type: 'span', _key: 'k1', text: 'Hello' }] },
];

const entry =
  (data: Record<string, unknown>): GetEntry =>
  async () => ({ entry: { data } });

describe('legal page view model', () => {
  it('carries the title, description and body of the published entry', async () => {
    const asked: string[] = [];
    const page = await loadLegalPage(async (collection, slug) => {
      asked.push(`${collection}/${slug}`);
      return { entry: { data: { title: 'Privacy Policy', description: 'What we process.', body } } };
    }, 'privacy');

    expect(asked).toEqual(['legal/privacy']);
    expect(page).toEqual({
      ok: true,
      view: { title: 'Privacy Policy', description: 'What we process.', body },
    });
  });

  it('leaves out empty and missing fields', async () => {
    expect(await loadLegalPage(entry({ title: '   ', body: [] }), 'terms')).toEqual({ ok: true, view: {} });
    expect(await loadLegalPage(entry({ title: null, description: '', body: null }), 'terms')).toEqual({
      ok: true,
      view: {},
    });
  });

  it('ignores a field the site no longer reads', async () => {
    expect(await loadLegalPage(entry({ title: 'Terms of Service', subtitle: 'old' }), 'terms')).toEqual({
      ok: true,
      view: { title: 'Terms of Service' },
    });
  });

  it('fails when there is no published entry', async () => {
    expect(await loadLegalPage(async () => ({ entry: null }), 'privacy')).toEqual({ ok: false });
  });

  it('fails when the database errors, whether the query reports it or throws', async () => {
    const error = new Error('D1_ERROR');
    expect(await loadLegalPage(async () => ({ entry: null, error }), 'privacy')).toEqual({ ok: false });
    expect(await loadLegalPage(() => Promise.reject(error), 'privacy')).toEqual({ ok: false });
  });
});
