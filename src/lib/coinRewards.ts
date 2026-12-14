/**
 * JägerCoin-Vergütung (Variante 1, Stand 2026-11-22).
 *
 * Ziel: 5000 Coins (= 50 € Rabatt) sind bei hoher Aktivität in etwa 6 Monaten
 * erreichbar. Zwei Quellen: täglicher Login und Check-in bei einer Aktion.
 * XP bleibt unverändert (Login +10, Check-in +100).
 */
export const LOGIN_REWARD_COINS = 20;
export const LOGIN_REWARD_XP = 10;
export const CHECKIN_REWARD_COINS = 60;
export const CHECKIN_REWARD_XP = 100;

/** Hinweistext im Shop — damit die Zahlen nur an einer Stelle gepflegt werden. */
export const COIN_EARN_HINT =
  `Coins gibt es fürs tägliche Reinschauen (+${LOGIN_REWARD_COINS}) und fürs Einchecken bei Aktionen (+${CHECKIN_REWARD_COINS}).`;
