import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';

/**
 * Icon-Button mit Pflicht-Label (aria-label + Tooltip). 44 × 44 px.
 * Optional mit Zähler-Badge (≥ 11 px, tabellarische Ziffern).
 */
type IconButtonVariant = 'ghost' | 'secondary' | 'primary' | 'danger';

const VARIANT: Record<IconButtonVariant, string> = {
  ghost: 'text-text-dim hover:bg-surface-elevated hover:text-text',
  secondary: 'border border-border-strong bg-surface-elevated text-text-muted hover:text-text hover:border-text-dim/50',
  primary: 'bg-accent text-accent-foreground hover:bg-accent-hover',
  danger: 'text-text-dim hover:bg-danger/12 hover:text-danger',
};

export interface IconButtonProps extends Omit<React.ComponentProps<'button'>, 'children'> {
  icon: LucideIcon;
  /** Pflicht: wird zu aria-label und title */
  label: string;
  variant?: IconButtonVariant;
  badge?: number | string | null;
  /** Akzent-Punkt statt Zahl (z. B. „heute ist was los") */
  dot?: boolean;
  iconClassName?: string;
}

export function CountBadge({ value, className }: { value: number | string; className?: string }) {
  const display = typeof value === 'number' && value > 9 ? '9+' : value;
  return (
    <span
      className={cn(
        'pointer-events-none inline-flex h-5 min-w-5 items-center justify-center rounded-xs bg-accent px-1',
        'font-display text-micro font-extrabold leading-none tabular-nums text-accent-foreground',
        className,
      )}
    >
      {display}
    </span>
  );
}

export default function IconButton({
  icon: Icon,
  label,
  variant = 'ghost',
  badge,
  dot,
  className,
  iconClassName,
  type = 'button',
  ...rest
}: IconButtonProps) {
  const hasBadge = badge !== undefined && badge !== null && badge !== 0 && badge !== '';
  return (
    <button
      type={type}
      aria-label={hasBadge ? `${label} (${badge})` : label}
      title={label}
      className={cn(
        'relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md transition-[color,background-color,border-color,transform] active:scale-95',
        'disabled:pointer-events-none disabled:opacity-40',
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      <Icon className={cn('h-5 w-5', iconClassName)} aria-hidden="true" />
      {hasBadge && <CountBadge value={badge!} className="absolute -right-0.5 -top-0.5" />}
      {!hasBadge && dot && (
        <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-accent ring-2 ring-surface" aria-hidden="true" />
      )}
    </button>
  );
}
