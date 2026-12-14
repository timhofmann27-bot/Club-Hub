import { format, isToday, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { cn } from '../../lib/utils';

/**
 * Datumsblock des Scoreboards: Wochentag · Tagesziffer · Monat.
 * Ersetzt die sechs verschiedenen „AUG 15"-Varianten der Seiten.
 * Heute wird als Akzentblock hervorgehoben.
 */
const SIZE = {
  sm: { box: 'w-11 py-1', day: 'text-xl' },
  md: { box: 'w-12 py-1', day: 'text-2xl' },
  lg: { box: 'w-16 py-1.5', day: 'text-[2rem]' },
} as const;

export interface DateBadgeProps {
  date: Date | string;
  size?: keyof typeof SIZE;
  /** Hervorheben (z. B. heute / nächste Aktion). Standard: automatisch für heute */
  highlight?: boolean;
  className?: string;
}

export default function DateBadge({ date, size = 'md', highlight, className }: DateBadgeProps) {
  const d = typeof date === 'string' ? parseISO(date) : date;
  if (Number.isNaN(d.getTime())) return null;
  const active = highlight ?? isToday(d);
  const s = SIZE[size];
  return (
    <div
      className={cn(
        'flex shrink-0 flex-col items-center justify-center rounded-md border text-center',
        active ? 'border-accent bg-accent text-accent-foreground' : 'border-border-strong bg-surface-elevated text-text',
        s.box,
        className,
      )}
      aria-label={format(d, 'EEEE, d. MMMM', { locale: de })}
      role="img"
    >
      <span className={cn('font-display text-micro font-bold uppercase leading-none tracking-[0.12em]', active ? 'text-accent-foreground/80' : 'text-accent')}>
        {format(d, 'EEEEEE', { locale: de })}
      </span>
      <span className={cn('bc-number mt-0.5', s.day)}>{format(d, 'd')}</span>
      <span className={cn('font-display text-micro font-bold uppercase leading-none tracking-[0.12em]', active ? 'text-accent-foreground/80' : 'text-text-dim')}>
        {format(d, 'MMM', { locale: de }).replace('.', '')}
      </span>
    </div>
  );
}
