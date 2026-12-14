import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Accessibility Audit', () => {
  test('should not have accessibility violations on homepage', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('h1, h2');
    // '/' redirectet ohne Login auf /login — dort blendet die Karte über 1.2s
    // ein. Erst nach Animationsende scannen, sonst falsche Kontrast-Verstöße.
    await page.waitForFunction(() => {
      const el = document.querySelector('[class*="max-w-[400px]"]') as HTMLElement | null;
      return !!el && getComputedStyle(el).opacity === '1';
    });

    const accessibilityScanResults = await new AxeBuilder({ page }).analyze();
    
    expect(accessibilityScanResults.violations).toEqual([]);
  });

  test('should not have accessibility violations on login page', async ({ page }) => {
    await page.goto('/login');
    await page.waitForSelector('input[type="text"]');
    // Die Login-Karte blendet über 1.2s ein (motion.div opacity auf dem
    // max-w-[400px]-Wrapper). Während der Einblendung misst axe durch die
    // Transparenz abgedunkelte Farben und meldet falsche Kontrast-Verstöße —
    // erst nach Animationsende scannen. Direkt auf den animierten Wrapper
    // warten (nicht auf .bg-surface-muted: es gibt mehrere davon, und nur
    // die Eltern-Opacity animiert).
    await page.waitForFunction(() => {
      const el = document.querySelector('[class*="max-w-[400px]"]') as HTMLElement | null;
      return !!el && getComputedStyle(el).opacity === '1';
    });

    const accessibilityScanResults = await new AxeBuilder({ page }).analyze();
    
    expect(accessibilityScanResults.violations).toEqual([]);
  });

  test('should have proper heading hierarchy', async ({ page }) => {
    await page.goto('/login');
    
    const h1Count = await page.locator('h1').count();
    expect(h1Count).toBe(1);
  });

  test('should have accessible buttons', async ({ page }) => {
    await page.goto('/login');
    
    const buttons = page.locator('button');
    const count = await buttons.count();
    
    for (let i = 0; i < count; i++) {
      const button = buttons.nth(i);
      const hasText = await button.textContent();
      const hasAriaLabel = await button.getAttribute('aria-label');
      
      expect(hasText || hasAriaLabel).toBeTruthy();
    }
  });

  test('should have proper color contrast', async ({ page }) => {
    await page.goto('/login');
    await page.waitForSelector('input[type="text"]');
    // Wie oben: erst nach der 1.2s-Einblendung scannen, sonst falsche Verstöße.
    // withRules statt withTags — 'color-contrast' ist eine Regel-ID, kein Tag,
    // mit withTags lief der Test bisher leer und ohne Aussagekraft durch.
    await page.waitForFunction(() => {
      const el = document.querySelector('[class*="max-w-[400px]"]') as HTMLElement | null;
      return !!el && getComputedStyle(el).opacity === '1';
    });

    const accessibilityScanResults = await new AxeBuilder({ page })
      .withRules(['color-contrast'])
      .analyze();
    
    expect(accessibilityScanResults.violations).toEqual([]);
  });

  test('should support keyboard navigation', async ({ page }) => {
    await page.goto('/login');
    
    // Tab through all focusable elements
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    
    const focusedElement = page.locator(':focus');
    await expect(focusedElement).toBeVisible();
  });

  test('should have skip link', async ({ page }) => {
    await page.goto('/');
    
    const skipLink = page.locator('a[href="#main-content"], a:has-text("skip"), a:has-text("content")');
    if (await skipLink.count() > 0) {
      await expect(skipLink).toBeVisible();
    }
  });
});
