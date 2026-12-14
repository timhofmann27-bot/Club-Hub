import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';

/**
 * Einheitlicher Leerzustand: erklärt, was fehlt, und bietet optional
 * eine Aktion an. Icon und kurze Erklärung bilden eine Einheit.
 */
export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  compact?: boolean;
  className?: string;
}

export default function EmptyState({ icon: Icon, title, hint, action, compact = false, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center rounded-lg border border-border bg-surface-muted shadow-panel text-center',
        compact ? 'px-4 py-6' : 'px-5 py-10',
        className,
      )}
    >
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-accent-muted text-accent">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </span>
      <p className="font-display text-base font-bold text-text">{title}</p>
      {hint && <p className="mx-auto mt-1 max-w-xs text-sm leading-relaxed text-text-dim">{hint}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
