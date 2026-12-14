export const SHOP_THEME_CLASSES = [
  'stealth-dark',
  'patriot-red',
  'forest-green',
  'alpine-frost',
  'obsidian-night',
] as const;

export type ShopThemeClass = (typeof SHOP_THEME_CLASSES)[number];

export function isShopThemeClass(value: string | null | undefined): value is ShopThemeClass {
  return !!value && (SHOP_THEME_CLASSES as readonly string[]).includes(value);
}

/**
 * Hält die Statusleisten-Farbe (meta theme-color) synchron mit der
 * Seitenfläche des aktiven Themes — sonst bleibt sie im Shop-Theme
 * beim Standard-Hintergrund.
 */
export function syncThemeColorMeta() {
  if (typeof document === 'undefined') return;
  try {
    const surface = getComputedStyle(document.documentElement).getPropertyValue('--color-surface').trim() || '#f3f7f2';
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', surface);
  } catch {
    /* kein Browser-Kontext */
  }
}

export function applyShopTheme(theme: string | null | undefined) {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;
  root.classList.remove(...SHOP_THEME_CLASSES);

  if (isShopThemeClass(theme)) {
    root.classList.add(theme);
  }
  syncThemeColorMeta();
}
