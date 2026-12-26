/**
 * Preis- und Coin-Rabatt-Berechnung für den Club-Hub (echte Artikel).
 * Wird im Client zur Anzeige und auf dem Server verbindlich genutzt –
 * der Server rechnet immer selbst mit Preisen aus der Datenbank.
 *
 * Alle Beträge in Cent (ganze Zahlen). `rate` = Coins pro 1 €,
 * `maxPercent` = höchstens so viel Prozent des Bestellwerts per Coins.
 */
export interface PricedLine {
  unit_price_cents: number;
  qty: number;
}

export interface OrderCalc {
  subtotal_cents: number;
  /** höchstens einsetzbare Coins (Guthaben und Obergrenze berücksichtigt) */
  max_coins: number;
  coins_used: number;
  discount_cents: number;
  total_cents: number;
}

const toInt = (n: unknown) => (Number.isFinite(Number(n)) ? Math.floor(Number(n)) : 0);

export function calcOrder(
  lines: PricedLine[],
  coinsWanted: number,
  coinsAvailable: number,
  rate: number,
  maxPercent: number,
): OrderCalc {
  const subtotal = lines.reduce(
    (sum, l) => sum + Math.max(0, toInt(l.unit_price_cents)) * Math.max(0, toInt(l.qty)),
    0,
  );
  const safeRate = toInt(rate) > 0 ? toInt(rate) : 0;
  const pct = Math.min(100, Math.max(0, toInt(maxPercent)));

  if (subtotal === 0 || safeRate === 0 || pct === 0) {
    return { subtotal_cents: subtotal, max_coins: 0, coins_used: 0, discount_cents: 0, total_cents: subtotal };
  }

  const maxDiscount = Math.floor((subtotal * pct) / 100);
  // Coins für den maximalen Rabatt, begrenzt durch das Guthaben.
  const maxCoinsByCap = Math.floor((maxDiscount * safeRate) / 100);
  const maxCoins = Math.max(0, Math.min(toInt(coinsAvailable), maxCoinsByCap));

  const wanted = Math.max(0, Math.min(toInt(coinsWanted), maxCoins));
  // Rabatt nur in ganzen Cent; dann nur so viele Coins abbuchen, wie für
  // diesen Rabatt wirklich nötig sind (keine Coins „verschenken“).
  const discount = Math.min(maxDiscount, Math.floor((wanted * 100) / safeRate));
  const coinsUsed = discount > 0 ? Math.min(wanted, Math.ceil((discount * safeRate) / 100)) : 0;

  return {
    subtotal_cents: subtotal,
    max_coins: maxCoins,
    coins_used: coinsUsed,
    discount_cents: discount,
    total_cents: Math.max(0, subtotal - discount),
  };
}

export function formatEuro(cents: number): string {
  return (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

/** Standardgrößen für T-Shirts & Co. (Admin kann eigene ergänzen). */
export const DEFAULT_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];

/**
 * Euro-Eingabe vom Handy in Cent: „12,50“, „12.5“, „12 €“, „0“ → Cent;
 * leer, negativ, Text oder über der Grenze → null.
 * Standardgrenze 1.000 € (Shop/Strafen), Beiträge erlauben bis 10.000 €.
 */
export function parseEuroInput(value: string, maxCents = 100_000): number | null {
  const cleaned = value.replace(/\s|€/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  return Number.isFinite(cents) && cents >= 0 && cents <= maxCents ? cents : null;
}

/** Cent → Eingabetext fürs Zahlenfeld („12,50“). */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}
