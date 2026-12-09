import { expect, test } from '@playwright/test';

test('the connect button explains that the Adena extension is missing instead of failing silently', async ({ page }) => {
  await page.goto('/integrate');
  const button = page.getByRole('button', { name: 'Connect wallet' });
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.getByRole('status').filter({ hasText: /Adena extension/i })).toBeVisible();
});
