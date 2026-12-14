import { Loader2, type LucideIcon } from 'lucide-react';
import { Link, type LinkProps } from 'react-router-dom';
import { cn } from '../../lib/utils';

/**
 * Button-Familie des Broadcast-Looks. Eine Quelle für alle Varianten —
 * vorher gab es ~6 Primärbutton-Stile mit vier Textfarben und vier Radien.
 *
 * - Alle Größen ≥ 44 px Touch-Ziel.
 * - Schrift auf gefüllten Blöcken immer accent-foreground bzw. on-*.
 * - Links bekommen dieselbe Optik über <ButtonLink> oder buttonClasses().
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'outline';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-foreground hover:bg-accent-hover shadow-glow',
  secondary: 'border border-border-strong bg-surface-elevated text-text hover:bg-surface-muted hover:border-text-dim/50',
  outline: 'border border-accent/60 bg-transparent text-accent hover:bg-accent/10',
  ghost: 'text-text-muted hover:bg-surface-elevated hover:text-text',
  danger: 'bg-danger text-on-danger hover:brightness-110',
  success: 'bg-success text-on-success hover:brightness-110',
};

const SIZE: Record<ButtonSize, string> = {
  sm: 'min-h-11 px-3 text-xs gap-1.5',
  md: 'min-h-11 px-4 text-sm gap-2',
  lg: 'min-h-12 px-5 text-sm gap-2',
};

export function buttonClasses({
  variant = 'primary',
  size = 'md',
  block = false,
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; block?: boolean; className?: string } = {}) {
  return cn(
    'inline-flex select-none items-center justify-center rounded-md font-sans font-semibold',
    'transition-[color,background-color,border-color,filter,transform] duration-150 active:scale-[0.97]',
    'disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45',
    VARIANT[variant],
    SIZE[size],
    block && 'w-full',
    className,
  );
}

interface CommonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  icon?: LucideIcon;
  iconRight?: LucideIcon;
  loading?: boolean;
}

export type ButtonProps = CommonProps & React.ComponentProps<'button'>;

const iconSize: Record<ButtonSize, string> = { sm: 'h-4 w-4', md: 'h-4 w-4', lg: 'h-4 w-4' };

export default function Button({
  variant,
  size = 'md',
  block,
  icon: Icon,
  iconRight: IconRight,
  loading = false,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, size, block, className })}
      {...rest}
    >
      {loading ? (
        <Loader2 className={cn(iconSize[size], 'shrink-0 animate-spin')} aria-hidden="true" />
      ) : (
        Icon && <Icon className={cn(iconSize[size], 'shrink-0')} aria-hidden="true" />
      )}
      {children}
      {IconRight && !loading && <IconRight className={cn(iconSize[size], 'shrink-0')} aria-hidden="true" />}
    </button>
  );
}

export function ButtonLink({
  variant,
  size = 'md',
  block,
  icon: Icon,
  iconRight: IconRight,
  className,
  children,
  ...rest
}: Omit<CommonProps, 'loading'> & LinkProps) {
  return (
    <Link className={buttonClasses({ variant, size, block, className })} {...rest}>
      {Icon && <Icon className={cn(iconSize[size], 'shrink-0')} aria-hidden="true" />}
      {children}
      {IconRight && <IconRight className={cn(iconSize[size], 'shrink-0')} aria-hidden="true" />}
    </Link>
  );
}
