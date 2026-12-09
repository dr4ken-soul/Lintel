import { expect, test } from '@playwright/test';

const ROUTES = ['/', '/vault', '/inspect', '/integrate', '/s/single-outflow-cap'];

test.describe('route coverage', () => {
  for (const route of ROUTES) {
    test(`${route} renders with the Lintel shell`, async ({ page }) => {
      const response = await page.goto(route);
      expect(response?.status()).toBeLessThan(400);
      await expect(page.getByRole('banner')).toBeVisible();
      await expect(page.getByRole('contentinfo')).toBeVisible();
      await expect(page.getByRole('main')).toBeVisible();
    });
  }
});

test('the home page states the approved value proposition', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Session caps limit how much an agent can spend. Lintel governs what its code is allowed to do.',
  );
  await expect(page.getByRole('heading', { name: 'Living Statute Ledger' })).toBeVisible();
});

test('the vault renders the customs crossing ledger', async ({ page }) => {
  await page.goto('/vault');
  await expect(page.getByRole('heading', { name: 'Customs Crossing Ledger' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
});

test('a statute route renders the living statute sheet', async ({ page }) => {
  await page.goto('/s/single-outflow-cap');
  await expect(page.getByRole('heading', { level: 1, name: 'Single Outflow Cap' })).toBeVisible();
  await expect(page.getByText('MaxSingleOutflow').first()).toBeVisible();
});

test('a valid statute permalink shows the rule, predicate, params and SHA', async ({ page }) => {
  const token = Buffer.from(
    JSON.stringify({
      v: 1,
      id: 'single-outflow-cap',
      kind: 'MaxSingleOutflow',
      rule: 'No single agent action may move more than 1 GNOT out of the treasury in one crossing.',
      predicate: 'amount <= 1000000ugnot',
      params: ['1000000ugnot'],
    }),
    'utf8',
  )
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const response = await page.goto(`/s/${token}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1, name: 'single-outflow-cap' })).toBeVisible();
  await expect(page.getByText('Predicate', { exact: true })).toBeVisible();
  await expect(page.getByText('Params', { exact: true })).toBeVisible();
  await expect(page.getByText('SHA-256', { exact: true })).toBeVisible();
  await expect(page.getByText('Live registration', { exact: true })).toBeVisible();
});

test('a malformed statute permalink renders the halt sheet with HTTP 200', async ({ page }) => {
  const response = await page.goto('/s/not-a-statute');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1, name: 'Halted permalink' })).toBeVisible();
  await expect(page.getByText('HTTP 200 · malformed input', { exact: true })).toBeVisible();
});
