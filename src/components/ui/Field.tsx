import { useId } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';

/**
 * Formularfelder: Input, Textarea, Select.
 * - text-base (16 px) → kein iOS-Zoom beim Fokus
 * - ≥ 48 px hoch, 8 px Radius, Label als Mikro-Label
 * - Fehler werden per aria-invalid/aria-describedby angebunden
 */
const CONTROL =
  'w-full rounded-md border border-border bg-surface-elevated text-base text-text placeholder:text-text-dim/80 ' +
  'transition-[border-color,box-shadow] focus:border-accent/70 focus:outline-none focus:ring-2 focus:ring-accent/25 ' +
  'disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-danger/70';

interface FieldShellProps {
  id: string;
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

function FieldShell({ id, label, hint, error, className, children }: FieldShellProps) {
  return (
    <div className={cn('space-y-2', className)}>
      {label && (
        <label htmlFor={id} className="bc-label bc-label--plain">
          {label}
        </label>
      )}
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-sm text-text-dim">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

function describedBy(id: string, error?: React.ReactNode, hint?: React.ReactNode) {
  if (error) return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
}

interface SharedProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  icon?: LucideIcon;
  /** Klassen für den äußeren Wrapper (Abstände im Formular) */
  wrapperClassName?: string;
}

export function Input({ label, hint, error, icon: Icon, wrapperClassName, className, id, ...rest }: SharedProps & React.ComponentProps<'input'>) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} className={wrapperClassName}>
      <div className="relative">
        {Icon && (
          <Icon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-text-dim" aria-hidden="true" />
        )}
        <input
          id={fieldId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(fieldId, error, hint)}
          className={cn(CONTROL, 'min-h-11 py-2.5', Icon ? 'pl-11 pr-4' : 'px-4', className)}
          {...rest}
        />
      </div>
    </FieldShell>
  );
}

export function Textarea({ label, hint, error, wrapperClassName, className, id, rows = 4, ...rest }: Omit<SharedProps, 'icon'> & React.ComponentProps<'textarea'>) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} className={wrapperClassName}>
      <textarea
        id={fieldId}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, error, hint)}
        className={cn(CONTROL, 'min-h-24 resize-y px-4 py-2.5 leading-relaxed', className)}
        {...rest}
      />
    </FieldShell>
  );
}

export function Select({ label, hint, error, icon: Icon, wrapperClassName, className, id, children, ...rest }: SharedProps & React.ComponentProps<'select'>) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} className={wrapperClassName}>
      <div className="relative">
        {Icon && (
          <Icon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-text-dim" aria-hidden="true" />
        )}
        <select
          id={fieldId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(fieldId, error, hint)}
          className={cn(CONTROL, 'min-h-11 appearance-none bg-[length:1rem] bg-[right_1rem_center] bg-no-repeat py-2.5 pr-10', Icon ? 'pl-11' : 'pl-4', className)}
          style={{
            backgroundImage:
              "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23a39a8e' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
          }}
          {...rest}
        >
          {children}
        </select>
      </div>
    </FieldShell>
  );
}
