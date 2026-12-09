import { expect, test } from '@playwright/test';

/**
 * Global chrome contract: header heights, the four-tab bottom bar, the
 * absence of a hamburger, the live footer colophon, the native canvas and
 * the type system.
 */

test('the desktop header is h-14 and shows the primary nav', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const header = page.getByRole('banner');
  await expect(header).toBeVisible();
  const height = await header.evaluate((node) => node.getBoundingClientRect().height);
  expect(height).toBe(56);
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
});

test('the mobile header is h-12 and there is no hamburger', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/');
  const header = page.getByRole('banner');
  const height = await header.evaluate((node) => node.getBoundingClientRect().height);
  expect(height).toBe(48);

  const hamburgers = await page
    .getByRole('button')
    .filter({ has: page.locator('[aria-label*="menu" i]') })
    .count();
  expect(hamburgers).toBe(0);
  await expect(page.locator('header button[aria-expanded]')).toHaveCount(0);
});

test('the mobile bottom bar is fixed h-16 with four tabs', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Primary mobile' });
  await expect(nav).toBeVisible();

  const box = await nav.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { height: rect.height, bottom: rect.bottom, position: getComputedStyle(node).position };
  });
  expect(box.height).toBe(64);
  expect(box.position).toBe('fixed');
  expect(Math.round(box.bottom)).toBe(780);

  await expect(nav.getByRole('link')).toHaveCount(4);
});

test('the footer is a three-column colophon that reports the live node state', async ({ page }) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await expect(footer).toBeVisible();

  const columns = await footer.evaluate((node) => {
    const grid = node.querySelector('.grid');
    if (!grid) return 0;
    return getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length;
  });
  expect(columns).toBe(3);

  const colophon = footer.getByTestId('footer-network-state');
  await expect(colophon).toBeVisible();
  await expect(colophon).toHaveAttribute('data-network-state', /live|offline|unknown/);
  await expect(footer).toContainText('Newsreader / Instrument Sans / JetBrains Mono');
});

test('the backdrop is a native canvas', async ({ page }) => {
  await page.goto('/');
  const canvas = page.locator('canvas.canvas-surface');
  await expect(canvas).toHaveCount(1);
  const drawn = await canvas.evaluate((node) => {
    const element = node as HTMLCanvasElement;
    return element.width > 0 && element.height > 0;
  });
  expect(drawn).toBe(true);
});

test('the type system is Newsreader display, Instrument Sans UI, JetBrains Mono artifacts', async ({ page }) => {
  await page.goto('/');
  const fonts = await page.evaluate(() => {
    const heading = document.querySelector('h1');
    const mono = document.querySelector('.ledger-mono');
    const body = getComputedStyle(document.body);
    return {
      heading: heading ? getComputedStyle(heading).fontFamily : '',
      mono: mono ? getComputedStyle(mono).fontFamily : '',
      body: body.fontFamily,
      tabular: body.fontVariantNumeric,
    };
  });
  expect(fonts.heading).toContain('Newsreader');
  expect(fonts.body).toContain('Instrument Sans');
  expect(fonts.mono).toContain('JetBrains Mono');
  expect(fonts.tabular).toContain('tabular-nums');
});

test('no element rounds past 2px', async ({ page }) => {
  await page.goto('/');
  const worst = await page.evaluate(() => {
    let max = 0;
    for (const node of Array.from(document.querySelectorAll('body *'))) {
      const radius = getComputedStyle(node).borderRadius;
      for (const value of radius.split(' ')) {
        const parsed = Number.parseFloat(value);
        if (!Number.isNaN(parsed) && parsed > max) max = parsed;
      }
    }
    return max;
  });
  expect(worst).toBeLessThanOrEqual(2);
});
