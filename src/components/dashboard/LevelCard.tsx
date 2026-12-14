import { Zap } from 'lucide-react';
import Panel from '../ui/Panel';

const XP_PER_LEVEL = 100;

interface LevelCardProps {
  xp: number;
}

/** Kompakte Level-Anzeige: Ring mit Level-Ziffer, XP-Balken bis zum nächsten Level. */
export default function LevelCard({ xp }: LevelCardProps) {
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  const inLevel = xp % XP_PER_LEVEL;
  const pct = inLevel / XP_PER_LEVEL;
  const R = 20;
  const CIRC = 2 * Math.PI * R;

  return (
    <Panel padding="sm" className="flex items-center gap-3 px-4">
      <div className="relative h-12 w-12 shrink-0">
        <svg viewBox="0 0 48 48" className="h-12 w-12 -rotate-90" aria-hidden="true">
          <circle cx="24" cy="24" r={R} fill="none" strokeWidth="4" className="stroke-surface-elevated" />
          <circle
            cx="24"
            cy="24"
            r={R}
            fill="none"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={CIRC}
            strokeDashoffset={CIRC * (1 - pct)}
            className="stroke-accent transition-[stroke-dashoffset] duration-700"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center bc-number text-lg text-text">{level}</span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="bc-label bc-label--plain flex items-center gap-1">
          <Zap className="h-3.5 w-3.5 text-accent" aria-hidden="true" /> Level {level}
        </p>
        <p className="mt-0.5 text-sm font-semibold text-text">
          {inLevel === 0 ? 'Starte dein Level!' : `${XP_PER_LEVEL - inLevel} XP bis Level ${level + 1}`}
        </p>
        <div
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-elevated"
          role="progressbar"
          aria-label="Fortschritt bis zum nächsten Level"
          aria-valuemin={0}
          aria-valuemax={XP_PER_LEVEL}
          aria-valuenow={inLevel}
        >
          <div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${Math.max(4, pct * 100)}%` }} />
        </div>
      </div>
    </Panel>
  );
}
