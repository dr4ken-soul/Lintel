import { expect, test } from '@playwright/test';

/**
 * The approved home screen: the exact lead and proof, the Living Statute
 * Ledger with live clauses from the realm, the inline unfold, the composer
 * workflow, and the sticky crossing trace rail.
 */

const LEAD =
  'Session caps limit how much an agent can spend. Lintel governs what its code is allowed to do.';
const PROOF =
  'Write a plain-language rule, compile it into deterministic Gno, and halt any crossing call that violates it on Onyx.';

test('the home hero states the approved lead and proof verbatim', async ({ page }) => {
  await page.goto('/');
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(LEAD);
  await expect(heading).toHaveCSS('text-align', 'left');
  await expect(page.getByText(PROOF, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
});

test('the approved first viewport keeps the ledger row and rail in view without overlap', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  const header = page.getByRole('banner');
  await expect(header).toHaveCSS('height', '56px');

  const ledger = page.getByRole('region', { name: 'Living Statute Ledger' });
  const rail = page.getByRole('complementary', { name: 'Crossing trace' });
  const [ledgerBox, railBox] = await Promise.all([ledger.boundingBox(), rail.boundingBox()]);

  expect(ledgerBox).not.toBeNull();
  expect(railBox).not.toBeNull();
  expect(ledgerBox!.x + ledgerBox!.width).toBeLessThanOrEqual(railBox!.x);

  const firstRow = page.locator('[data-testid="ledger-clause"]').first();
  if ((await page.locator('[data-testid="ledger-clause"]').count()) > 0) {
    const rowBox = await firstRow.boundingBox();
    expect(rowBox).not.toBeNull();
    expect(rowBox!.y).toBeGreaterThanOrEqual(0);
    expect(rowBox!.y + rowBox!.height).toBeLessThanOrEqual(900);
    await expect(firstRow).toContainText('§01');
  }
});

test('the home screen renders the Living Statute Ledger with live clauses', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Living Statute Ledger' })).toBeVisible();

  const clauses = page.locator('[data-testid="ledger-clause"]');
  const count = await clauses.count();

  if (count > 0) {
    // Every clause is indexed §01, §02, … in statute order.
    await expect(clauses.first()).toContainText('§01');
    // A clause unfolds in place to show its rule, predicate and receipts.
    await clauses.first().getByRole('button').first().click();
    await expect(page.getByText('Rule', { exact: true })).toBeVisible();
    await expect(page.getByText('Predicate', { exact: true })).toBeVisible();
    await expect(page.getByText('Receipts', { exact: true })).toBeVisible();
  } else {
    // No clauses means the realm could not be read: the page must say why
    // instead of pretending the statute is empty and clean.
    const ledger = page.getByRole('region', { name: 'Living Statute Ledger' });
    await expect(ledger.getByRole('alert')).toBeVisible();
    await expect(ledger.getByRole('button', { name: 'Retry' })).toBeVisible();
  }
});

test('the composer opens from the draft action and holds the real fields', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ Draft new clause' }).first().click();

  const composer = page.getByRole('region', { name: 'Clause composer' });
  await expect(composer).toBeVisible();
  await expect(composer.getByRole('textbox', { name: /Rule in plain language/ })).toBeVisible();
  await expect(composer.getByRole('textbox', { name: /Target realm/ })).toBeVisible();
  await expect(composer.getByRole('textbox', { name: /Clause ID/ })).toBeVisible();
  await expect(composer.getByRole('button', { name: 'Compile with Groq' })).toBeVisible();
});

test('a failed compile halts in place and offers a retry', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '+ Draft new clause' }).first().click();

  const composer = page.getByRole('region', { name: 'Clause composer' });
  await composer
    .getByRole('textbox', { name: /Rule in plain language/ })
    .fill('No agent may move more than 1 GNOT out of the treasury in a single crossing.');
  await composer.getByRole('button', { name: 'Compile with Groq' }).click();

  // Without a server-side Groq key the route answers with an explicit error,
  // and the panel keeps it in place with a retry.
  const alert = composer.locator('[role="alert"]');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(/GROQ_API_KEY|not configured|request failed/i);
  await expect(composer.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('the crossing trace rail is present and sticky beside the ledger', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  const rail = page.getByRole('complementary', { name: 'Crossing trace' });
  await expect(rail).toBeVisible();

  const sticky = await rail.evaluate((node) => {
    const wrapper = node.parentElement;
    return wrapper ? getComputedStyle(wrapper).position : '';
  });
  expect(sticky).toBe('sticky');
});
