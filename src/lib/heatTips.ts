/**
 * heatTips — wiederverwendbare Logik für Hitzewarnungen.
 *
 * Vorher hartcodiert in HeatWarning.tsx und weather-watch.
 * Ausgelagert hierhin, damit:
 * - Texte an einer Stelle gepflegt werden
 * - Schwellen einfach getestet werden können
 * - Cronjob und UI die gleiche Quelle nutzen
 */

export type HeatLevel = 'warm' | 'hot' | 'extreme';

export interface HeatLevelThreshold {
  level: HeatLevel;
  minTemp: number; // inklusive ab diesem Wert
}

export const HEAT_LEVEL_THRESHOLDS: readonly HeatLevelThreshold[] = [
  { level: 'warm', minTemp: 30 },
  { level: 'hot', minTemp: 33 },
  { level: 'extreme', minTemp: 36 },
] as const;

export interface HeatTips {
  warm: string[];
  hot: string[];
  extreme: string[];
}

/**
 * Verhaltens-Tipps pro Stufe.
 * Tipps sind bewusst kurz und konkret — sie werden in der App
 * und in der Telegram-Nachricht gleich angezeigt.
 */
export const HEAT_TIPS: HeatTips = {
  warm: [
    'Wasser mitbringen nicht vergessen',
  ],
  hot: [
    'Wasser mitbringen (mind. 1,5l pro Person)',
    'Kopfbedeckung und Sonnencreme empfohlen',
  ],
  extreme: [
    'Mehrere Liter Wasser pro Person einplanen',
    'Schattenpausen einbauen, Sonnencreme mitbringen',
    'Bei Kreislauf-Problemen oder Hitzschlag-Symptomen sofort raus aus der Sonne',
  ],
};

export interface GetHeatTipsOptions {
  rainProb?: number; // 0-100
}

/**
 * getHeatLevel — null wenn unter 30°C.
 */
export function getHeatLevel(tempMax: number): HeatLevel | null {
  if (tempMax < HEAT_LEVEL_THRESHOLDS[0].minTemp) return null;
  // Threshold-Liste ist aufsteigend sortiert → letzte Übereinstimmung gewinnt
  let result: HeatLevel | null = null;
  for (const t of HEAT_LEVEL_THRESHOLDS) {
    if (tempMax >= t.minTemp) result = t.level;
  }
  return result;
}

/**
 * getHeatTips — liefert die passenden Tipps.
 * Bei warm + niedriger Regenwahrscheinlichkeit wird ein zusätzlicher
 * Sonnenschutz-Hinweis angehängt (Trockenheit = hohe UV-Belastung).
 */
export function getHeatTips(level: HeatLevel, opts: GetHeatTipsOptions = {}): string[] {
  const base = HEAT_TIPS[level];
  const rain = opts.rainProb;
  // Bei warm/hot ohne Regen: Sonnenschutz-Hinweis dazu.
  // Bei extreme: kein Extra-Hinweis nötig (Tipps dort sind schon explizit).
  if (level !== 'extreme' && rain !== undefined && rain < 20) {
    return [...base, 'Kaum Regen — Sonnenschutz wichtig'];
  }
  return [...base];
}