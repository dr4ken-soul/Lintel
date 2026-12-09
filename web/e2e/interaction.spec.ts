import { expect, test } from '@playwright/test';

test('the mobile bottom navigation appears on a small viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Primary mobile' });
  await expect(nav).toBeVisible();
  await nav.getByRole('link', { name: 'Vault' }).click();
  await expect(page).toHaveURL(/\/vault$/);
});

test('the statute preview dialog opens and closes', async ({ page }) => {
  await page.goto('/vault');
  await page.getByRole('button', { name: 'Preview' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('the compile route reports a missing Groq key instead of inventing a result', async ({ page }) => {
  await page.goto('/integrate');
  await page.getByRole('button', { name: 'Compile clause' }).click();
  const alert = page.locator('p[role="alert"]');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(/GROQ_API_KEY|not configured/i);
});

test('the health endpoint reports the node state honestly', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.ok()).toBeTruthy();
  const body = await response.json();
  expect(['live', 'offline']).toContain(body.network.state);
  expect(typeof body.groq.configured).toBe('boolean');
});
