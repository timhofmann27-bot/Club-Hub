import { cn } from '../../lib/utils';

/**
 * Panel — das Grundmodul jeder Seite (ersetzt ember-card, glass,
 * SectionCard-Kopien). Kopfzeile als Mikro-Label mit Akzentquadrat,
 * optional ein farbiger Akzentbalken links (Bauchbinden-Kante).
 */
type PanelTone = 'default' | 'raised' | 'accent' | 'success' | 'warning' | 'danger';
type BarTone = 'accent' | 'success' | 'warning' | 'danger' | 'info' | 'sport';

const TONE: Record<PanelTone, string> = {
  default: '',
  raised: 'bc-panel--raised',
  accent: 'border-accent/40 bg-accent/[0.07]',
  success: 'border-success/40 bg-success/[0.07]',
  warning: 'border-warning/40 bg-warning/[0.07]',
  danger: 'border-danger/45 bg-danger/[0.08]',
};

const BAR: Record<BarTone, string> = {
  accent: '[--bc-bar:var(--color-accent)]',
  success: '[--bc-bar:var(--color-success)]',
  warning: '[--bc-bar:var(--color-warning)]',
  danger: '[--bc-bar:var(--color-danger)]',
  info: '[--bc-bar:var(--color-info)]',
  sport: '[--bc-bar:var(--color-sport)]',
};

const PADDING = {
  none: '',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-5',
} as const;

export interface PanelProps extends Omit<React.HTMLAttributes<HTMLElement>, 'title'> {
  as?: 'section' | 'div' | 'article' | 'aside' | 'header';
  /** Mikro-Label in der Kopfzeile */
  label?: React.ReactNode;
  /** Rechte Seite der Kopfzeile (Zähler, Button, Sticker) */
  action?: React.ReactNode;
  tone?: PanelTone;
  /** Farbiger Balken an der linken Kante */
  bar?: BarTone | false;
  padding?: keyof typeof PADDING;
}

export default function Panel({
  as: Tag = 'section',
  label,
  action,
  tone = 'default',
  bar = false,
  padding = 'md',
  className,
  children,
  ...rest
}: PanelProps) {
  return (
    <Tag
      className={cn('bc-panel', TONE[tone], bar && cn('bc-accent-bar', BAR[bar]), PADDING[padding], className)}
      {...rest}
    >
      {(label || action) && (
        <div className="mb-3 flex min-h-6 items-center justify-between gap-3">
          {label ? <span className="bc-label min-w-0">{label}</span> : <span />}
          {action}
        </div>
      )}
      {children}
    </Tag>
  );
}
