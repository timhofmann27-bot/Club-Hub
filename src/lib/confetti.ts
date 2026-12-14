import confetti from 'canvas-confetti';
import type { ShopRarity } from './shopCatalog.ts';
import { accentColor, textColor } from './themeColors.ts';

/**
 * Zündet einen thematisch abgestimmten Konfetti-Effekt beim Kauf eines Shop-Artikels.
 * Legendär: Gold-/Amber-Feuerwerk von beiden Seiten.
 * Episch: Violetter Sternenregen.
 * Selten: Eisblauer Partikel-Burst.
 * Gewöhnlich: JT-Ember-Oranger Funkenregen.
 */
export function celebratePurchase(rarity: ShopRarity = 'common') {
  if (typeof window === 'undefined') return;

  if (rarity === 'legendary') {
    const duration = 1800;
    const end = Date.now() + duration;
    const colors = ['#f59e0b', '#d97706', '#fbbf24', textColor(), accentColor()];

    const frame = () => {
      confetti({
        particleCount: 5,
        angle: 60,
        spread: 60,
        origin: { x: 0, y: 0.7 },
        colors,
      });
      confetti({
        particleCount: 5,
        angle: 120,
        spread: 60,
        origin: { x: 1, y: 0.7 },
        colors,
      });
      if (Date.now() < end) {
        requestAnimationFrame(frame);
      }
    };
    frame();
  } else if (rarity === 'epic') {
    confetti({
      particleCount: 65,
      spread: 80,
      origin: { y: 0.6 },
      colors: ['#a855f7', '#8b5cf6', '#c084fc', accentColor()],
    });
  } else if (rarity === 'rare') {
    confetti({
      particleCount: 45,
      spread: 65,
      origin: { y: 0.65 },
      colors: ['#38bdf8', '#0ea5e9', '#7dd3fc', textColor()],
    });
  } else {
    confetti({
      particleCount: 35,
      spread: 50,
      origin: { y: 0.7 },
      colors: [accentColor(), '#f97316', '#fb923c', textColor()],
    });
  }
}

/**
 * Spektakuläre Enthüllung beim Öffnen einer Mystery-Box.
 */
export function celebrateDrop(rarity: ShopRarity) {
  celebratePurchase(rarity);
}

/**
 * Feuerwerk beim Erreichen des Sparziels oder Levelaufstiegs.
 */
export function celebrateGoalReached() {
  if (typeof window === 'undefined') return;
  confetti({
    particleCount: 80,
    spread: 100,
    origin: { y: 0.55 },
    colors: ['#22c55e', '#10b981', accentColor(), '#eab308', textColor()],
  });
}
