import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { StatusTone } from '../../lib/rsvpStatus';

/**
 * Scoreboard — Kennzahlen als TV-Anzeigetafel: Zellen mit Trennlinien,
 * schmale fette Ziffern, Label in Versalien. Ein Ton färbt die Ziffer.
 */
const VALUE_TONE: Record<StatusTone, string> = {
  neutral: 'text-text',
  accent: 'text-accent',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
  sport: 'text-sport',
};

export interface ScoreItem {
  label: string;
  value: React.ReactNode;
  tone?: StatusTone;
  icon?: LucideIcon;
  /** Kleine Zusatzzeile unter dem Label */
  hint?: string;
}

export function StatTile({ label, value, tone = 'neutral', icon: Icon, hint, className }: ScoreItem & { className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1 px-3 py-2.5', className)}>
      <span className="flex items-center gap-1.5 font-display text-micro font-bold uppercase tracking-[0.12em] text-text-dim">
        {Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
        <span className="truncate">{label}</span>
      </span>
      <span className={cn('bc-number text-2xl', VALUE_TONE[tone])}>{value}</span>
      {hint && <span className="truncate text-xs text-text-dim">{hint}</span>}
    </div>
  );
}

export default function Scoreboard({ items, className }: { items: ScoreItem[]; className?: string }) {
  // Trennlinien über gap-px auf Rahmenfarbe: funktioniert für 2, 3 und 4
  // Zellen und beim Umbruch 2×2 → 4×1 ohne Sonderregeln je Kind.
  return (
    <div
      className={cn(
        'grid gap-px overflow-hidden rounded-lg border border-border bg-border',
        items.length === 2 && 'grid-cols-2',
        items.length === 3 && 'grid-cols-3',
        items.length >= 4 && 'grid-cols-2 sm:grid-cols-4',
        className,
      )}
    >
      {items.map((item) => (
        <StatTile key={item.label} {...item} className="bg-surface-muted" />
      ))}
    </div>
  );
}
