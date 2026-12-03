/// <reference lib="dom" />
import { expect, test } from '@playwright/test';

/** Contrast of two computed `rgb()` colours; both are opaque in the shipped tokens. */
function ratio(a: string, b: string): number {
  const lum = (css: string) => {
    const [r, g, b2] = css
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map((v) => {
        const c = Number(v) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

for (const scheme of ['light', 'dark'] as const) {
  test(`login field borders reach 3:1 against the page (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/login');
    const email = page.getByLabel('Email');
    await expect(email).toBeVisible();
    // Paints each computed colour (oklch, after `light-dark()` has resolved) onto a canvas and reads back sRGB.
    const colors = await email.evaluate((el) => {
      const ctx = document.createElement('canvas').getContext('2d')!;
      const resolve = (value: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = value;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        return `rgb(${r}, ${g}, ${b})`;
      };
      return {
        border: resolve(getComputedStyle(el).borderTopColor),
        page: resolve(getComputedStyle(document.body).backgroundColor),
      };
    });
    expect(ratio(colors.border, colors.page)).toBeGreaterThanOrEqual(3);
  });
}

test('the logo is exposed once and the tab icon is set', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('img', { name: 'money-tracker.online' })).toHaveCount(1);
  await expect(page.locator('link[rel="icon"][href="/favicon.svg"]')).toHaveCount(1);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
});
