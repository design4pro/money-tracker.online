import { describe, expect, it } from 'vitest';
import { loadHeaderFooter, type GetEntry } from '~/lib/site-content';

/** A filled settings entry, with wording that differs from the starting content. */
const filled = {
  header_github: 'Code',
  header_docs: 'Manual',
  header_app: 'Sign in',
  footer_product_title: 'Tool',
  footer_resources_title: 'Help',
  footer_source_title: 'Code and license',
  footer_legal_title: 'Rules',
  footer_features: 'What it does',
  footer_faq: 'Questions',
  footer_app: 'App',
  footer_demo: 'Try it',
  footer_docs: 'Guides',
  footer_github: 'Repository',
  footer_deploy: 'Host it',
  footer_source_code: 'Read the source',
  footer_license: 'The license',
  footer_privacy: 'Privacy',
  footer_terms: 'Terms',
  app_url: 'https://app.example.com',
  docs_url: 'https://docs.example.com',
  deploy_url: 'https://deploy.example.com',
};

const repository = 'https://github.com/design4pro/money-tracker.online';
const license = `${repository}/blob/main/LICENSE`;

const entry =
  (data: Record<string, unknown>): GetEntry =>
  async () => ({ entry: { data } });

async function view(data: Record<string, unknown>, demoEnabled = false) {
  const loaded = await loadHeaderFooter(entry(data), { demoEnabled });
  if (!loaded.ok) throw new Error('The settings entry did not load');
  return loaded.view;
}

const footerLabels = (footer: { links: { label: string }[] }[]) =>
  footer.flatMap(({ links }) => links.map(({ label }) => label));

describe('header and footer view model', () => {
  it('reads the one settings entry and fills every slot, with the code URLs and anchors', async () => {
    const asked: string[] = [];
    const loaded = await loadHeaderFooter(
      async (collection, slug) => {
        asked.push(`${collection}/${slug}`);
        return { entry: { data: filled } };
      },
      { demoEnabled: false },
    );

    expect(asked).toEqual(['settings/site']);
    expect(loaded).toEqual({
      ok: true,
      view: {
        header: {
          links: [
            { label: 'Code', href: repository },
            { label: 'Manual', href: 'https://docs.example.com' },
          ],
          app: { label: 'Sign in', href: 'https://app.example.com' },
        },
        footer: [
          {
            title: 'Tool',
            links: [
              { label: 'What it does', href: '/#features' },
              { label: 'Questions', href: '/#faq' },
              { label: 'App', href: 'https://app.example.com' },
            ],
          },
          {
            title: 'Help',
            links: [
              { label: 'Guides', href: 'https://docs.example.com' },
              { label: 'Repository', href: repository },
              { label: 'Host it', href: 'https://deploy.example.com' },
            ],
          },
          {
            title: 'Code and license',
            links: [
              { label: 'Read the source', href: repository },
              { label: 'The license', href: license },
            ],
          },
          {
            title: 'Rules',
            links: [
              { label: 'Privacy', href: '/privacy' },
              { label: 'Terms', href: '/terms' },
            ],
          },
        ],
      },
    });
  });

  it('shows Live demo only in the demo build', async () => {
    expect((await view(filled, true)).footer[0]?.links.at(-1)).toEqual({
      label: 'Try it',
      href: 'https://app.money-tracker.online/demo',
    });
    expect(footerLabels((await view(filled, false)).footer)).not.toContain('Try it');
  });

  it('leaves out a link whose label is empty or missing', async () => {
    const { header_github: _missing, ...data } = filled;
    const { header, footer } = await view({ ...data, header_app: '  ', footer_faq: '', footer_privacy: null });

    expect(header).toEqual({ links: [{ label: 'Manual', href: 'https://docs.example.com' }] });
    expect(footerLabels(footer)).not.toContain('Questions');
    expect(footerLabels(footer)).not.toContain('Privacy');
  });

  it('leaves out every link to a destination whose URL field is empty or missing', async () => {
    const { docs_url: _missing, ...data } = filled;
    const { header, footer } = await view({ ...data, app_url: '', deploy_url: null });

    expect(header).toEqual({ links: [{ label: 'Code', href: repository }] });
    for (const label of ['App', 'Guides', 'Host it']) expect(footerLabels(footer)).not.toContain(label);
  });

  it.each(['javascript:alert(1)', ' JavaScript:alert(1)'])(
    'leaves out the app links for the URL %j',
    async (app_url) => {
      const { header, footer } = await view({ ...filled, app_url });

      expect(header.app).toBeUndefined();
      expect(footerLabels(footer)).not.toContain('App');
    },
  );

  it('keeps the AGPL source and license links when their labels are empty or missing', async () => {
    const { footer_source_code: _missing, ...data } = filled;
    const { footer } = await view({ ...data, footer_license: ' ' });

    expect(footer[2]?.links).toEqual([
      { label: 'Source code', href: repository },
      { label: 'License AGPL-3.0', href: license },
    ]);
  });

  it('keeps the source links in an entry with nothing in it, and leaves out titles and empty columns', async () => {
    expect(await view({})).toEqual({
      header: { links: [] },
      footer: [
        {
          links: [
            { label: 'Source code', href: repository },
            { label: 'License AGPL-3.0', href: license },
          ],
        },
      ],
    });
  });

  it('fails when there is no published entry or the database errors', async () => {
    const options = { demoEnabled: false };
    const error = new Error('D1_ERROR');
    expect(await loadHeaderFooter(async () => ({ entry: null }), options)).toEqual({ ok: false });
    expect(await loadHeaderFooter(async () => ({ entry: null, error }), options)).toEqual({ ok: false });
    expect(await loadHeaderFooter(() => Promise.reject(error), options)).toEqual({ ok: false });
  });
});
