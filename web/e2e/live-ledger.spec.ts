import { expect, test } from '@playwright/test';

/**
 * Live rendering contract, verified against a stub Onyx node.
 *
 * The suite runs against a stub RPC only when GNO_RPC_URL points at one; the
 * default suite runs against whatever node is configured and asserts the
 * honest-state contract either way.
 */
test.describe('ledger rendering', () => {
  test('the ledger renders either rows or an explicit reason', async ({ page }) => {
    await page.goto('/vault');
    await expect(page.getByRole('heading', { name: 'Customs Crossing Ledger' })).toBeVisible();

    const rows = page.locator('[data-testid="ledger-row"]');
    const count = await rows.count();

    if (count > 0) {
      // Every row must carry a verdict, and it must be one of the two states.
      const verdicts = await rows.evaluateAll((elements) =>
        elements.map((element) => (element as HTMLElement).dataset.verdict),
      );
      for (const verdict of verdicts) {
        expect(['ALLOWED', 'HALTED']).toContain(verdict);
      }
    } else {
      // No rows means the realm could not be read: the page must say why
      // instead of pretending the ledger is clean.
      const empty = page.locator('.ledger p');
      await expect(empty).toBeVisible();
      await expect(empty).not.toHaveText('');
    }
  });

  test('the network badge reports a definite state', async ({ page }) => {
    await page.goto('/');
    const badge = page.getByTestId('network-badge');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAttribute('data-network-state', /live|offline|unknown/);
  });
});
