import { describe, expect, it } from 'vitest';
import { loadHomePage, toScriptJson, type GetEntry } from '~/lib/site-content';

/** A filled home entry, with wording that differs from the starting content. */
const filled = {
  page_title: 'Page title',
  page_description: 'Page description',
  hero_badges: [{ label: 'One' }, { label: 'Two' }],
  hero_title: 'Hero title',
  hero_lead: 'Hero lead',
  hero_try_free: 'Start',
  hero_open_app: 'Go to the app',
  hero_demo: 'See the demo',
  showcase: [
    { title: 'First', text: 'First text', screenshot: 'spending', alt: 'First picture' },
    { title: 'Second', text: 'Second text', screenshot: 'overview', alt: 'Second picture' },
  ],
  features_heading: 'Cards',
  features: [{ icon: 'target', title: 'Card', text: 'Card text' }],
  demo_title: 'Demo title',
  demo_text: 'Demo text',
  demo_action: 'Open demo',
  mcp_status: 'Later',
  mcp_title: 'MCP title',
  mcp_text: 'MCP text',
  oss_title: 'Source title',
  oss_text: 'Source text',
  oss_deploy: 'Host it',
  oss_github: 'Read it',
  faq_heading: 'Asked',
  faq: [
    { question: 'Why?', answer: 'Because.' },
    { question: 'How?', answer: 'Like this.' },
  ],
  cta_title: 'End title',
  cta_text: 'End text',
  cta_try_free: 'Join',
  cta_github: 'Browse',
};

const settings = { app_url: 'https://app.example.com', deploy_url: 'https://deploy.example.com' };

const repository = 'https://github.com/design4pro/money-tracker.online';
const signUp = 'https://app.money-tracker.online/login?mode=sign-up';
const demoUrl = 'https://app.money-tracker.online/demo';

const entries =
  (home: Record<string, unknown>, site: Record<string, unknown> = settings): GetEntry =>
  async (collection) => ({ entry: { data: collection === 'home' ? home : site } });

async function view(home: Record<string, unknown>, demoEnabled = false, site?: Record<string, unknown>) {
  const loaded = await loadHomePage(entries(home, site), { demoEnabled });
  if (!loaded.ok) throw new Error('The home entry did not load');
  return loaded.view;
}

describe('home page view model', () => {
  it('reads the home entry and the settings entry and fills every section, with the code URLs', async () => {
    const asked: string[] = [];
    const loaded = await loadHomePage(
      async (collection, slug) => {
        asked.push(`${collection}/${slug}`);
        return { entry: { data: collection === 'home' ? filled : settings } };
      },
      { demoEnabled: false },
    );

    expect(asked.sort()).toEqual(['home/home', 'settings/site']);
    expect(loaded.ok && loaded.view).toEqual({
      title: 'Page title',
      description: 'Page description',
      hero: {
        badges: ['One', 'Two'],
        title: 'Hero title',
        lead: 'Hero lead',
        tryFree: { label: 'Start', href: signUp },
        secondary: { label: 'Go to the app', href: 'https://app.example.com' },
      },
      showcase: [
        {
          id: 'features',
          title: 'First',
          text: 'First text',
          picture: { screenshot: 'spending', alt: 'First picture' },
        },
        {
          id: 'showcase-2',
          title: 'Second',
          text: 'Second text',
          picture: { screenshot: 'overview', alt: 'Second picture' },
        },
      ],
      features: { heading: 'Cards', cards: [{ icon: 'target', title: 'Card', text: 'Card text' }] },
      mcp: { status: 'Later', title: 'MCP title', text: 'MCP text' },
      openSource: {
        title: 'Source title',
        text: 'Source text',
        deploy: { label: 'Host it', href: 'https://deploy.example.com' },
        github: { label: 'Read it', href: repository },
      },
      faq: {
        heading: 'Asked',
        items: [
          { question: 'Why?', answer: 'Because.' },
          { question: 'How?', answer: 'Like this.' },
        ],
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: [
            { '@type': 'Question', name: 'Why?', acceptedAnswer: { '@type': 'Answer', text: 'Because.' } },
            { '@type': 'Question', name: 'How?', acceptedAnswer: { '@type': 'Answer', text: 'Like this.' } },
          ],
        },
      },
      cta: {
        title: 'End title',
        text: 'End text',
        tryFree: { label: 'Join', href: signUp },
        github: { label: 'Browse', href: repository },
      },
    });
  });

  it('has the demo section and the demo button in the demo build only', async () => {
    const on = await view(filled, true);
    expect(on.hero.secondary).toEqual({ label: 'See the demo', href: demoUrl });
    expect(on.demo).toEqual({ title: 'Demo title', text: 'Demo text', action: { label: 'Open demo', href: demoUrl } });
    expect((await view(filled, false)).demo).toBeUndefined();
  });

  it('leaves out an element whose field is empty or missing', async () => {
    const { hero_title: _missing, ...home } = filled;
    const result = await view({ ...home, hero_lead: '  ', hero_try_free: null, oss_github: '', mcp_status: '' });

    expect(result.hero.title).toBeUndefined();
    expect(result.hero.lead).toBeUndefined();
    expect(result.hero.tryFree).toBeUndefined();
    expect(result.openSource.github).toBeUndefined();
    expect(result.mcp).toEqual({ title: 'MCP title', text: 'MCP text' });
  });

  it('leaves out an empty badge, card, showcase item and FAQ entry without an answer or a question', async () => {
    const result = await view({
      ...filled,
      hero_badges: [{ label: ' ' }, {}, { label: 'Kept' }],
      showcase: [{ alt: 'Nothing to describe' }, { title: 'Words only' }],
      features: [{ icon: 'globe' }, { text: 'Text only' }],
      faq: [{ question: 'No answer?' }, { answer: 'No question.' }, { question: 'Why?', answer: 'Because.' }],
    });

    expect(result.hero.badges).toEqual(['Kept']);
    expect(result.showcase).toEqual([{ id: 'features', title: 'Words only' }]);
    expect(result.features?.cards).toEqual([{ text: 'Text only' }]);
    expect(result.faq?.items).toEqual([{ question: 'Why?', answer: 'Because.' }]);
    expect(result.faq?.jsonLd?.mainEntity).toHaveLength(1);
  });

  it('leaves out a screenshot without a description, so no picture is silent to a screen reader', async () => {
    const result = await view({ ...filled, showcase: [{ title: 'First', screenshot: 'overview', alt: ' ' }] });

    expect(result.showcase).toEqual([{ id: 'features', title: 'First' }]);
  });

  it('ignores a screenshot or icon the code does not have', async () => {
    const result = await view({
      ...filled,
      showcase: [{ title: 'First', screenshot: 'gone' }],
      features: [{ icon: 'rocket', title: 'Card' }],
    });

    expect(result.showcase).toEqual([{ id: 'features', title: 'First' }]);
    expect(result.features?.cards).toEqual([{ title: 'Card' }]);
  });

  it('leaves out the buttons whose destination in the settings is empty or can run script', async () => {
    const result = await view(filled, false, { app_url: 'javascript:alert(1)', deploy_url: '' });

    expect(result.hero.secondary).toBeUndefined();
    expect(result.openSource.deploy).toBeUndefined();
  });

  it('moves #features to the feature cards when there is no showcase item', async () => {
    expect((await view(filled)).features).not.toHaveProperty('id');
    expect((await view({ ...filled, showcase: [] })).features?.id).toBe('features');
  });

  it('falls back to the site name for an empty or missing browser title and search description', async () => {
    const { page_title: _missing, ...home } = filled;
    const result = await view({ ...home, page_description: '' });

    expect(result.title).toBe('money-tracker.online');
    expect(result.description).toBe('money-tracker.online');
  });

  it('keeps only the sections the code fills when the entry has nothing in it', async () => {
    expect(await view({}, true)).toEqual({
      title: 'money-tracker.online',
      description: 'money-tracker.online',
      hero: { badges: [] },
      showcase: [],
      openSource: {},
    });
  });

  it('writes the FAQ JSON-LD so that an answer cannot close its script element', async () => {
    const answer = '</script><script>alert(1)</script>';
    const { faq } = await view({ ...filled, faq: [{ question: 'Why?', answer }] });
    const script = toScriptJson(faq!.jsonLd!);

    expect(script).not.toContain('<');
    expect(JSON.parse(script).mainEntity[0].acceptedAnswer.text).toBe(answer);
  });

  it('fails when there is no published entry or the database errors', async () => {
    const options = { demoEnabled: false };
    const error = new Error('D1_ERROR');
    const without =
      (missing: string): GetEntry =>
      async (collection) => ({ entry: collection === missing ? null : { data: {} } });

    expect(await loadHomePage(without('home'), options)).toEqual({ ok: false });
    expect(await loadHomePage(without('settings'), options)).toEqual({ ok: false });
    expect(await loadHomePage(async () => ({ entry: null, error }), options)).toEqual({ ok: false });
    expect(await loadHomePage(() => Promise.reject(error), options)).toEqual({ ok: false });
  });
});
