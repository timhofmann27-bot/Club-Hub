import { cn } from '../../lib/utils';

/**
 * Pulsierender LIVE-Punkt (laufende Aktion). Rein dekorativ — der
 * Status steht immer zusätzlich als Text daneben („Läuft", „LIVE").
 * Bei reduzierter Bewegung pulsiert nichts (globale Regel).
 */
export default function LiveDot({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('relative inline-flex h-2 w-2 shrink-0 rounded-full bg-current text-danger animate-live', className)}
    />
  );
}
