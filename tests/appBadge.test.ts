import test from 'node:test';
import assert from 'node:assert/strict';
import { updateAppBadge, clearAppBadge } from '../src/lib/appBadge.ts';

test('appBadge: updateAppBadge und clearAppBadge werfen nicht bei fehlender Unterstützung', () => {
  assert.doesNotThrow(() => {
    updateAppBadge(5);
    updateAppBadge(0);
    clearAppBadge();
  });
});

test('appBadge: ruft navigator.setAppBadge und clearAppBadge auf wenn verfügbar', () => {
  let badgeSet: number | null = null;
  let cleared = false;

  const originalSet = (navigator as any).setAppBadge;
  const originalClear = (navigator as any).clearAppBadge;

  try {
    Object.defineProperty(navigator, 'setAppBadge', {
      value: async (count: number) => {
        badgeSet = count;
      },
      configurable: true,
      writable: true,
    });

    Object.defineProperty(navigator, 'clearAppBadge', {
      value: async () => {
        cleared = true;
      },
      configurable: true,
      writable: true,
    });

    updateAppBadge(3);
    assert.equal(badgeSet, 3);

    updateAppBadge(0);
    assert.equal(cleared, true);

    cleared = false;
    clearAppBadge();
    assert.equal(cleared, true);
  } finally {
    if (originalSet) {
      Object.defineProperty(navigator, 'setAppBadge', { value: originalSet, configurable: true });
    } else {
      delete (navigator as any).setAppBadge;
    }
    if (originalClear) {
      Object.defineProperty(navigator, 'clearAppBadge', { value: originalClear, configurable: true });
    } else {
      delete (navigator as any).clearAppBadge;
    }
  }
});
