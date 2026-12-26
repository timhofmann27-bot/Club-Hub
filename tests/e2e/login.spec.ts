import { test, expect } from '@playwright/test';

test.describe('Login', () => {
  test('should display login form', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('input[type="text"]')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();
    // Eine Anmeldung für alle: keine Auswahl zwischen Mitglied und Verwaltung.
    await expect(page.getByRole('button', { name: 'Anmelden', exact: true })).toBeVisible();
    await expect(page.getByText('Verwaltung', { exact: true })).toHaveCount(0);
  });
});
