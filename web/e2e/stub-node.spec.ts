import { expect, test } from '@playwright/test';

/**
 * Runs only when GNO_RPC_URL points at the local stub node
 * (`node scripts/stub-node.mjs`), which reproduces the Onyx payload shape.
 */
const stubEnabled = Boolean(process.env.LINTEL_STUB_RPC);

test.describe('stub node', () => {
  test.skip(!stubEnabled, 'LINTEL_STUB_RPC is not set');
  test('the ledger renders both verdicts from the realm payload', async ({ page }) => {
    await page.goto('/vault');
    const rows = page.locator('[data-testid="ledger-row"]');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveAttribute('data-verdict', 'ALLOWED');
    await expect(rows.nth(1)).toHaveAttribute('data-verdict', 'HALTED');
    await expect(page.getByTestId('network-badge')).toHaveAttribute('data-network-state', 'live');
  });

  test('the home ledger shows the live clauses numbered §01, §02, §03', async ({ page }) => {
    await page.goto('/');
    const clauses = page.locator('[data-testid="ledger-clause"]');
    await expect(clauses).toHaveCount(3);
    await expect(clauses.nth(0)).toContainText('§01');
    await expect(clauses.nth(1)).toContainText('§02');
    await expect(clauses.nth(2)).toContainText('§03');
    await expect(clauses.nth(0)).toContainText('MaxSingleOutflow');
    await expect(clauses.nth(2)).toContainText('Dormant');
  });

  test('a clause unfolds in place to show its rule, predicate and receipts', async ({ page }) => {
    await page.goto('/');
    const first = page.locator('[data-testid="ledger-clause"]').first();
    await first.getByRole('button').first().click();

    const ledger = page.getByRole('region', { name: 'Living Statute Ledger' });
    await expect(ledger.getByText('Rule', { exact: true })).toBeVisible();
    await expect(ledger.getByText('Predicate', { exact: true })).toBeVisible();
    await expect(ledger.getByText('Receipts', { exact: true })).toBeVisible();
    // The predicate is the deterministic Gno for the clause kind.
    await expect(ledger.getByText('return amount <= 1000000')).toBeVisible();
    // The receipt decided by this clause is listed with its verdict.
    await expect(ledger.locator('[data-testid="ledger-clause"]').first().getByText('ALLOWED')).toBeVisible();
  });

  test('the crossing trace rail lists the recorded crossings with their verdicts', async ({ page }) => {
    await page.goto('/');
    const rail = page.getByRole('complementary', { name: 'Crossing trace' });
    const items = rail.locator('[data-testid="trace-rail-item"]');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toHaveAttribute('data-verdict', 'ALLOWED');
    await expect(items.nth(1)).toHaveAttribute('data-verdict', 'HALTED');
    await expect(items.nth(1)).toContainText('recipient is not on the allowlist');
  });
});
