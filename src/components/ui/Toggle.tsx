import { cn } from '../../lib/utils';

/**
 * Schalter mit echter switch-Semantik (role="switch", aria-checked) und
 * Pflicht-Label. Der Aus-Zustand ist deutlich sichtbar (vorher bg-border
 * auf dunkler Fläche → kaum zu erkennen).
 */
export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Zugänglicher Name — sichtbar, wenn `showLabel`, sonst nur aria-label */
  label: string;
  description?: React.ReactNode;
  showLabel?: boolean;
  disabled?: boolean;
  className?: string;
}

export function ToggleSwitch({ checked, onChange, label, disabled }: Pick<ToggleProps, 'checked' | 'onChange' | 'label' | 'disabled'>) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-11 w-14 shrink-0 items-center rounded-md px-1 transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-45',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'relative block h-7 w-12 rounded-sm border transition-colors',
          checked ? 'border-accent bg-accent' : 'border-border-strong bg-surface',
        )}
      >
        <span
          className={cn(
            'absolute top-1/2 block h-5 w-5 -translate-y-1/2 rounded-xs transition-[left,background-color]',
            checked ? 'left-[calc(100%-1.375rem)] bg-accent-foreground' : 'left-0.5 bg-text-dim',
          )}
        />
      </span>
    </button>
  );
}

export default function Toggle({ checked, onChange, label, description, showLabel = true, disabled, className }: ToggleProps) {
  if (!showLabel) return <ToggleSwitch checked={checked} onChange={onChange} label={label} disabled={disabled} />;
  return (
    <div className={cn('flex min-h-11 items-center justify-between gap-4', className)}>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-text">{label}</p>
        {description && <p className="mt-0.5 text-sm text-text-dim">{description}</p>}
      </div>
      <ToggleSwitch checked={checked} onChange={onChange} label={label} disabled={disabled} />
    </div>
  );
}
