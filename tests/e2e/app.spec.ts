import { test, expect } from '@playwright/test';

test.describe('Club-Hub App', () => {
  test('should load the app', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#root')).toBeVisible();
  });
});
