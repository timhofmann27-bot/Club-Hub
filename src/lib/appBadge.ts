/**
 * W3C App Badging API Helper
 *
 * Zeigt einen Zähler (z. B. offene Rückmeldungen) direkt auf dem PWA-App-Icon
 * auf dem Homescreen / in der Taskleiste an.
 * Unterstützt von modernen Android-Browsern (PWA), Chrome/Edge Desktop und Safari iOS PWA.
 */

export function updateAppBadge(count: number): void {
  if (typeof navigator !== 'undefined' && 'setAppBadge' in navigator) {
    try {
      if (count > 0) {
        navigator.setAppBadge(count).catch(() => {});
      } else {
        navigator.clearAppBadge().catch(() => {});
      }
    } catch {
      // Safe fail
    }
  }
}

export function clearAppBadge(): void {
  if (typeof navigator !== 'undefined' && 'clearAppBadge' in navigator) {
    try {
      navigator.clearAppBadge().catch(() => {});
    } catch {
      // Safe fail
    }
  }
}
