import { expect, test } from '@playwright/test';

import { seedAssignedFood } from './api';
import { assignedShownAndHeld, gotoHydrated } from './helpers';

// Runs in the opt-in Firefox project only (playwright.config.ts): Firefox puts typed text back into a server-rendered
// field on reload, without an input event.

test('after a reload the Assigned field shows what it holds, so Set saves what the user sees', async ({ page }) => {
  await seedAssignedFood(page);
  await gotoHydrated(page, '/budget');
  const field = page.getByLabel('Assigned for Food');
  await expect(field).toHaveValue('5.00');
  await field.fill('777');
  await field.blur();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  const { held, shown } = await assignedShownAndHeld(field);
  expect(shown, `what the field shows, holding "${held}"`).toBe(held);
});
