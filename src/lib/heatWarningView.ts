/**
 * heatWarningView — pure view-logic for HeatWarning.tsx.
 *
 * Extracts the temperature → level / label / tips / colors pipeline so the
 * React component only handles JSX. All tip data comes from HEAT_TIPS in
 * heatTips.ts — this module never hardcodes tip strings.
 *
 * Banner = full presentation with title, location, night-recovery hint.
 * Inline = compact card; shows max 3 tips; no location, no night hint.
 */
import { Thermometer, Sun, AlertTriangle, type LucideIcon } from 'lucide-react';
import {
  HEAT_TIPS,
  getHeatLevel,
  getHeatTips,
  type HeatLevel,
} from './heatTips.ts';

export interface HeatWarningInput {
  tempMax: number;
  tempMin?: number;
  rainProb?: number;
  location?: string;
}

export interface HeatColorTokens {
  bg: string;
  border: string;
  iconBg: string;
  title: string;
  tip: string;
}

export interface HeatWarningViewContent {
  level: HeatLevel;
  label: string;
  title: string;
  /** Banner-only: "Extreme Hitze erwartet — bis zu 40°C in Berlin" */
  titleWithLocation: string | null;
  icon: LucideIcon;
  tips: string[];
  colorTokens: HeatColorTokens;
  /** Banner-only, only when tempMin >= 20 */
  nightRecovery: string | null;
  roundedTempMax: number;
  ariaLive: 'polite' | 'assertive';
}

const COLOR_TOKENS: Record<HeatLevel, HeatColorTokens> = {
  warm: {
    bg: 'bg-warning/10',
    border: 'border-warning/30',
    iconBg: 'bg-warning/15 text-warning',
    title: 'text-warning',
    tip: 'text-text-muted',
  },
  hot: {
    bg: 'bg-accent/10',
    border: 'border-accent/40',
    iconBg: 'bg-accent/15 text-accent',
    title: 'text-accent',
    tip: 'text-text-muted',
  },
  extreme: {
    bg: 'bg-danger/10',
    border: 'border-danger/60',
    iconBg: 'bg-danger/15 text-danger',
    title: 'text-danger',
    tip: 'text-text-muted',
  },
};

const LABELS: Record<HeatLevel, { label: string; title: string; icon: LucideIcon }> = {
  warm: { label: 'Wärme', title: 'Warmes Wetter erwartet', icon: Thermometer },
  hot: { label: 'Hitze', title: 'Heißes Wetter erwartet', icon: Sun },
  extreme: { label: 'Extreme Hitze', title: 'Extreme Hitze erwartet', icon: AlertTriangle },
};

function buildBase(input: HeatWarningInput): HeatWarningViewContent | null {
  const level = getHeatLevel(input.tempMax);
  if (!level) return null;
  const meta = LABELS[level];
  const tips = getHeatTips(level, { rainProb: input.rainProb });
  const rounded = Math.round(input.tempMax);
  return {
    level,
    label: meta.label,
    title: meta.title,
    titleWithLocation: null,
    icon: meta.icon,
    tips,
    colorTokens: COLOR_TOKENS[level],
    nightRecovery: null,
    roundedTempMax: rounded,
    ariaLive: 'assertive',
  };
}

export function buildHeatBannerContent(input: HeatWarningInput): HeatWarningViewContent | null {
  const base = buildBase(input);
  if (!base) return null;
  const locationSuffix = input.location ? ` in ${input.location}` : '';
  const titleWithLocation = `${base.title} — bis zu ${base.roundedTempMax}°C${locationSuffix}`;
  const nightRecovery =
    input.tempMin !== undefined && input.tempMin >= 20
      ? `Auch nachts ${Math.round(input.tempMin)}°C — schlechte Erholung`
      : null;
  return { ...base, titleWithLocation, nightRecovery };
}

export function buildHeatInlineContent(input: HeatWarningInput): HeatWarningViewContent | null {
  const base = buildBase(input);
  if (!base) return null;
  // Inline: kompakt, max 3 Tipps, kein Ort, kein Nacht-Hinweis.
  const tips = base.tips.slice(0, 3);
  return {
    ...base,
    tips,
    titleWithLocation: null,
    nightRecovery: null,
    ariaLive: 'polite',
  };
}
