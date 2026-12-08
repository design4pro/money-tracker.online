import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { faq } from '../seed/home/content';

test('home page has the key content and links', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  for (const name of ['Multi-currency', 'Budgets', 'Goals', 'Recurring payments']) {
    await expect(page.getByRole('heading', { level: 3, name })).toBeVisible();
  }
  await expect(page.getByRole('link', { name: 'Deploy to Cloudflare' }).first()).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Open the app' })).toHaveAttribute(
    'href',
    'https://app.money-tracker.online',
  );
  await expect(page.getByRole('link', { name: 'Source code' })).toBeVisible();
  // Out of product scope, so never advertised.
  await expect(page.getByText(/invest|venture/i)).toHaveCount(0);
});

test('hero offers Try free as the orange primary and no MCP claim', async ({ page, request }) => {
  await page.goto('/');
  const hero = page.getByRole('region', { name: /know where your money goes/i });
  await expect(hero.getByRole('link', { name: 'Try free' })).toHaveAttribute(
    'href',
    'https://app.money-tracker.online/login?mode=sign-up',
  );
  await expect(hero.getByRole('link', { name: 'Open the app' })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link', { name: 'Open the app' })).toBeVisible();
  await expect(hero.getByRole('link', { name: 'Deploy to Cloudflare' })).toHaveCount(0);
  await expect(hero.getByText(/MCP/)).toHaveCount(0);
  const html = await (await request.get('/')).text();
  expect(html).toMatch(/<meta name="description" content="(?![^"]*MCP)[^"]+"/);
});

test('final call to action repeats Try free and links to GitHub', async ({ page }) => {
  await page.goto('/');
  const cta = page.getByRole('region', { name: 'Start tracking today.' });
  await expect(cta.getByRole('link', { name: 'Try free' })).toHaveAttribute(
    'href',
    'https://app.money-tracker.online/login?mode=sign-up',
  );
  await expect(cta.getByRole('link', { name: 'View on GitHub' })).toBeVisible();
});

test('footer groups links into Product, Resources, Source and Legal', async ({ page }) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  for (const name of ['Product', 'Resources', 'Source', 'Legal']) {
    await expect(footer.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  for (const name of ['Features', 'FAQ', 'Open the app', 'Docs', 'GitHub', 'Deploy to Cloudflare', 'Source code']) {
    await expect(footer.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await expect(footer.getByRole('link', { name: /AGPL-3\.0/ })).toBeVisible();
  await expect(footer.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
  await expect(footer.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms');
});

test('only one orange primary button per section', async ({ page }) => {
  await page.goto('/');
  const counts = await page
    .locator('main > section')
    .evaluateAll((sections) =>
      sections.map((section) => section.querySelectorAll('a.bg-primary, button.bg-primary').length),
    );
  for (const count of counts) expect(count).toBeLessThanOrEqual(1);
});

test('skip link moves focus to the main content', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations).toEqual([]);
  });
}

test('reflows at 320 px without horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test.describe('FAQ', () => {
  test('opens and closes with the keyboard and shows focus', async ({ page }) => {
    await page.goto('/');
    const details = page.locator('details').filter({ hasText: faq[0].question });
    const summary = details.locator('summary');
    await summary.focus();
    const outline = await summary.evaluate((el) => {
      const style = getComputedStyle(el);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
    });
    expect(outline.style).not.toBe('none');
    expect(outline.width).toBeGreaterThanOrEqual(2);

    await expect(details).not.toHaveAttribute('open', '');
    await page.keyboard.press('Enter');
    await expect(details).toHaveAttribute('open', '');
    await expect(page.getByText(faq[0].answer)).toBeVisible();
    await page.keyboard.press('Space');
    await expect(details).not.toHaveAttribute('open', '');
  });

  test('every question and answer is in the HTML served without JavaScript', async ({ request }) => {
    const html = await (await request.get('/')).text();
    for (const { question, answer } of faq) {
      expect(html).toContain(question);
      expect(html).toContain(answer);
    }
  });

  test('summaries are at least 44 px tall', async ({ page }) => {
    await page.goto('/');
    for (const summary of await page.locator('details > summary').all()) {
      expect((await summary.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
  });

  test('the FAQPage JSON-LD parses and matches the visible questions', async ({ page }) => {
    await page.goto('/');
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    const faqPage = blocks.map((b) => JSON.parse(b)).find((d) => d['@type'] === 'FAQPage');
    expect(faqPage['@context']).toBe('https://schema.org');
    expect(faqPage.mainEntity.map((q: { name: string }) => q.name)).toEqual(faq.map((f) => f.question));
    expect(faqPage.mainEntity[0].acceptedAnswer).toEqual({ '@type': 'Answer', text: faq[0].answer });
  });
});

test.describe('MCP', () => {
  test('is marked Planned and nothing claims it works today', async ({ page, request }) => {
    await page.goto('/');
    const section = page.getByRole('region', { name: /MCP server/ });
    await expect(section.getByText('Planned', { exact: true })).toBeVisible();
    await expect(section).toContainText('not built yet');

    // Every passage that mentions MCP, in the page, its meta tags and its structured data, says it is not available.
    const html = await (await request.get('/')).text();
    expect(html).not.toMatch(/built-in MCP|MCP server connects|Tool call:/i);
    expect(await page.locator('meta[name="description"]').getAttribute('content')).not.toMatch(/MCP/i);
    const passages = await page.locator('main p').allTextContents();
    for (const text of passages.filter((t) => /MCP/.test(t))) {
      expect(text).toMatch(/planned|not (yet|built)|nothing connects/i);
    }
  });
});

test.describe('feature screenshots', () => {
  const headings = ['Everything you own and owe.', 'See where it goes.'];

  test('both feature sections are present and the four cards stay as a compact grid after them', async ({ page }) => {
    await page.goto('/');
    for (const name of headings) await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    const order = await page.locator('main h2').allTextContents();
    expect(order.indexOf(headings[1])).toBeLessThan(order.indexOf('Everything you need to stay on top.'));
    await expect(page.getByRole('heading', { level: 3, name: 'Multi-currency' })).toBeVisible();
  });

  test('every screenshot has alt text, explicit size and lazy loading', async ({ page }) => {
    await page.goto('/');
    const images = await page.locator('picture img').all();
    expect(images).toHaveLength(headings.length);
    for (const image of images) {
      expect(((await image.getAttribute('alt')) ?? '').length).toBeGreaterThan(40);
      expect(Number(await image.getAttribute('width'))).toBeGreaterThan(0);
      expect(Number(await image.getAttribute('height'))).toBeGreaterThan(0);
      await expect(image).toHaveAttribute('loading', 'lazy');
    }
    // Every source states its own size too, so a swap to the phone or dark image keeps the reserved space.
    for (const source of await page.locator('picture source').all()) {
      expect(Number(await source.getAttribute('width'))).toBeGreaterThan(0);
      expect(Number(await source.getAttribute('height'))).toBeGreaterThan(0);
    }
  });

  const variants = [
    { scheme: 'light', width: 1280, expected: 'light-desktop' },
    { scheme: 'dark', width: 1280, expected: 'dark-desktop' },
    { scheme: 'light', width: 375, expected: 'light-mobile' },
    { scheme: 'dark', width: 375, expected: 'dark-mobile' },
  ] as const;
  for (const { scheme, width, expected } of variants) {
    test(`serves the ${expected} image (${scheme}, ${width} px)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      for (const image of await page.locator('picture img').all()) {
        await image.scrollIntoViewIfNeeded();
        await expect
          .poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
          .toBe(true);
        expect(await image.evaluate((el: HTMLImageElement) => el.currentSrc)).toContain(expected);
      }
    });
  }

  test('loading the screenshots does not shift the layout', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { shift: number };
      w.shift = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
          if (!entry.hadRecentInput) w.shift += entry.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto('/');
    for (const image of await page.locator('picture img').all()) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete)).toBe(true);
    }
    expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThan(0.01);
  });
});

test.describe('open source', () => {
  test('shows the license and the orange Deploy to Cloudflare button, with or without repository figures', async ({
    page,
  }) => {
    await page.goto('/');
    const section = page.getByRole('region', { name: /Open source/ });
    await expect(section.getByText('AGPL-3.0').first()).toBeVisible();
    await expect(section.getByRole('link', { name: 'Deploy to Cloudflare' })).toBeVisible();
    await expect(section.getByRole('link', { name: 'View on GitHub' })).toBeVisible();
  });
});
