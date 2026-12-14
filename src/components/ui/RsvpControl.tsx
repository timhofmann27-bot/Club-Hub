import { haptics } from '../../lib/haptics';
import { RSVP_META, type RsvpStatus } from '../../lib/rsvpStatus';
import { cn } from '../../lib/utils';

/**
 * Die Zusage-Entscheidung — drei dicke Farbblöcke. Der gewählte Zustand
 * füllt sich komplett in seiner Statusfarbe (Schrift: on-*-Token), die
 * anderen bleiben ruhige Panels. Vokabular: Dabei · Vielleicht · Absage.
 */
type Answer = Exclude<RsvpStatus, 'pending'>;

const ACTIVE: Record<Answer, string> = {
  yes: 'border-transparent bg-success text-on-success',
  maybe: 'border-transparent bg-warning text-on-warning',
  no: 'border-transparent bg-danger text-on-danger',
};

export interface RsvpControlProps {
  current: string | null | undefined;
  onRespond: (status: Answer) => void;
  /** „Vielleicht" ist nur bei weit entfernten Aktionen zulässig. */
  maybeDisabled?: boolean;
  disabled?: boolean;
  /** Kompakte Variante (z. B. für die eingeblendete Leiste) */
  compact?: boolean;
  className?: string;
}

export default function RsvpControl({ current, onRespond, maybeDisabled = false, disabled = false, compact = false, className }: RsvpControlProps) {
  return (
    <div className={cn('grid grid-cols-3 gap-2', className)} role="group" aria-label="Deine Rückmeldung">
      {(['yes', 'maybe', 'no'] as const).map((status) => {
        const meta = RSVP_META[status];
        const Icon = meta.icon;
        const isActive = current === status;
        const isBlocked = disabled || (status === 'maybe' && maybeDisabled);
        return (
          <button
            key={status}
            type="button"
            onClick={() => {
              if (status === 'yes') haptics.success();
              else if (status === 'maybe') haptics.lightClick();
              else haptics.warning();
              onRespond(status);
            }}
            disabled={isBlocked}
            aria-pressed={isActive}
            title={status === 'maybe' && maybeDisabled ? '„Vielleicht“ ist nur bei Aktionen möglich, die mehr als 30 Tage entfernt sind' : undefined}
            className={cn(
              'flex flex-col items-center justify-center gap-1 rounded-md border font-display font-bold uppercase tracking-[0.08em] transition-[background-color,border-color,color,transform] active:scale-[0.97]',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
              compact ? 'min-h-11 py-1.5 text-micro' : 'min-h-14 py-2 text-xs',
              isBlocked && !isActive
                ? 'cursor-not-allowed border-border bg-surface-muted/40 text-text-dim/50'
                : isActive
                  ? ACTIVE[status]
                  : 'border-border-strong bg-surface-elevated text-text-muted hover:border-text-dim/50 hover:text-text',
            )}
          >
            <Icon className={compact ? 'h-4 w-4 shrink-0' : 'h-5 w-5 shrink-0'} strokeWidth={2.25} aria-hidden="true" />
            <span>{meta.label}</span>
          </button>
        );
      })}
    </div>
  );
}
