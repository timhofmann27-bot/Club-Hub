import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { StatusTone } from '../../lib/rsvpStatus';

/**
 * Sticker — der Status-/Typ-Chip des Broadcast-Looks: eckig (6 px),
 * Versalien, Archivo. `solid` füllt den Block in der Tonfarbe.
 * Status nie nur über Farbe: immer mit Text (und optional Icon/Punkt).
 */
const OUTLINE: Record<StatusTone, string> = {
  neutral: 'border-border-strong bg-surface-elevated text-text-muted',
  accent: 'border-accent/45 bg-accent/12 text-accent',
  success: 'border-success/45 bg-success/12 text-success',
  warning: 'border-warning/45 bg-warning/12 text-warning',
  danger: 'border-danger/45 bg-danger/12 text-danger',
  info: 'border-info/45 bg-info/12 text-info',
  sport: 'border-sport/45 bg-sport/12 text-sport',
};

const SOLID: Record<StatusTone, string> = {
  neutral: 'border-transparent bg-text text-surface',
  accent: 'border-transparent bg-accent text-accent-foreground',
  success: 'border-transparent bg-success text-on-success',
  warning: 'border-transparent bg-warning text-on-warning',
  danger: 'border-transparent bg-danger text-on-danger',
  info: 'border-transparent bg-info text-on-info',
  sport: 'border-transparent bg-sport text-surface',
};

export interface StickerProps {
  tone?: StatusTone;
  solid?: boolean;
  icon?: LucideIcon;
  /** Kleiner Punkt vor dem Text (z. B. für Live-/Typ-Marker) */
  dot?: boolean;
  className?: string;
  children: React.ReactNode;
  title?: string;
}

export function stickerClasses(tone: StatusTone = 'neutral', solid = false) {
  return cn('bc-sticker', solid ? SOLID[tone] : OUTLINE[tone]);
}

export default function Sticker({ tone = 'neutral', solid = false, icon: Icon, dot, className, children, title }: StickerProps) {
  return (
    <span className={cn(stickerClasses(tone, solid), className)} title={title}>
      {dot && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />}
      {Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      {children}
    </span>
  );
}
