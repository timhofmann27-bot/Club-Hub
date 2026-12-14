import React from 'react';
import { Thermometer } from 'lucide-react';
import { buildHeatBannerContent, buildHeatInlineContent } from '../../lib/heatWarningView.ts';

interface HeatWarningProps {
  tempMax: number;          // Tageshöchsttemperatur in °C
  tempMin?: number;         // optional Tiefsttemperatur
  rainProb?: number;        // optional Regenwahrscheinlichkeit %
  location?: string;        // optional Ortsname
  variant?: 'banner' | 'inline';  // banner = oben groß, inline = in Wetter-Karte
}

/**
 * HeatWarning — wird ab 30°C eingeblendet.
 * - 30-32°C: "Wärme" (gelb)
 * - 33-35°C: "Hitze" (orange)
 * - ab 36°C: "Extreme Hitze" (rot, pulsierend)
 * - bei warm/hot und rainProb < 20: zusätzlicher UV-Hinweis
 *
 * Texte und Schwellen kommen aus src/lib/heatTips.ts (HEAT_TIPS, getHeatLevel,
 * getHeatTips) — keine Tipps sind in dieser Datei hartcodiert.
 *
 * View-Pipeline (level, label, title, tips, colors) liegt in
 * src/lib/heatWarningView.ts und ist ohne React testbar.
 */
export function HeatWarning({ tempMax, tempMin, rainProb, location, variant = 'banner' }: HeatWarningProps) {
  const input = { tempMax, tempMin, rainProb, location };
  const content = variant === 'inline'
    ? buildHeatInlineContent(input)
    : buildHeatBannerContent(input);
  if (!content) return null;

  const {
    level,
    label,
    titleWithLocation,
    icon: Icon,
    tips,
    colorTokens,
    nightRecovery,
    roundedTempMax,
    ariaLive,
  } = content;

  if (variant === 'inline') {
    return (
      <div
        role="status"
        aria-live={ariaLive}
        className={`mt-4 rounded-lg border p-4 ${colorTokens.bg} ${colorTokens.border}`}
      >
        <div className="flex items-start gap-3">
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${colorTokens.iconBg}`}>
            <Icon className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <p className={`bc-label bc-label--plain mb-1 ${colorTokens.title}`}>
              {label} · {roundedTempMax}°C erwartet
            </p>
            <ul className={`list-disc space-y-0.5 pl-4 text-sm leading-relaxed ${colorTokens.tip}`}>
              {tips.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    );
  }

  // Banner variant — große, aber ruhige Warnfläche im Ember-System.
  return (
    <div
      role="alert"
      aria-live={ariaLive}
      data-level={level}
      className={`relative overflow-hidden rounded-lg border p-4 ${colorTokens.bg} ${colorTokens.border}`}
    >
      <div className="relative z-10 flex items-start gap-3">
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-md ${colorTokens.iconBg}`}>
          <Icon className="h-6 w-6" />
        </div>
        <div className="flex-1 min-w-0">
          <p className={`bc-label bc-label--plain mb-1 ${colorTokens.title}`}>Hitze-Warnung</p>
          <p className="mb-2 font-display text-[1.0625rem] font-bold leading-tight text-text">{titleWithLocation}</p>
          <ul className={`list-disc space-y-1 pl-4 text-sm leading-relaxed ${colorTokens.tip}`}>
            {tips.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
          {nightRecovery && (
            <p className={`mt-3 flex items-center gap-2 font-display text-micro font-bold uppercase tracking-[0.1em] ${colorTokens.tip}`}>
              <Thermometer className="h-3.5 w-3.5" aria-hidden="true" /> {nightRecovery}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
