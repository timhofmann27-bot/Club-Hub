import { useEffect, useState } from 'react';
import { differenceInSeconds, parseISO } from 'date-fns';
import { cn } from '../../lib/utils';

/**
 * Live-Countdown als Farbblock-Reihe (Tage · Std · Min).
 * Eskaliert: neutral → Warnung (< 3 Tage) → Gefahr (< 24 h).
 * Ist der Termin vorbei, erscheint ein „Vorbei"-Block.
 */
function useSecondsLeft(target: string) {
  const [secondsLeft, setSecondsLeft] = useState(() => Math.max(0, differenceInSeconds(parseISO(target), new Date())));
  useEffect(() => {
    const tick = () => setSecondsLeft(Math.max(0, differenceInSeconds(parseISO(target), new Date())));
    tick();
    const finalHour = differenceInSeconds(parseISO(target), new Date()) < 3600;
    const timer = setInterval(tick, finalHour ? 1000 : 30_000);
    return () => clearInterval(timer);
  }, [target]);
  return secondsLeft;
}

export interface CountdownProps {
  target: string;
  isPast?: boolean;
  label?: string;
  className?: string;
}

export default function Countdown({ target, isPast = false, label = 'Los geht’s in', className }: CountdownProps) {
  const secondsLeft = useSecondsLeft(target);

  if (isPast || secondsLeft === 0) {
    return (
      <div className={cn('inline-flex items-center gap-2', className)}>
        <span className="bc-label bc-label--plain">Status</span>
        <span className="bc-sticker border-border-strong bg-surface-elevated text-text">Vorbei</span>
      </div>
    );
  }

  const days = Math.floor(secondsLeft / 86400);
  const hours = Math.floor((secondsLeft % 86400) / 3600);
  const minutes = Math.floor((secondsLeft % 3600) / 60);

  const tone =
    secondsLeft < 24 * 3600
      ? 'bg-danger text-on-danger'
      : secondsLeft < 3 * 86400
        ? 'bg-warning text-on-warning'
        : 'border border-border-strong bg-surface-elevated text-text';

  const parts: Array<[number, string]> = [
    ...(days > 0 ? [[days, days === 1 ? 'Tag' : 'Tage'] as [number, string]] : []),
    [hours, 'Std'],
    [minutes, 'Min'],
  ];

  return (
    <div
      className={cn('flex flex-wrap items-center gap-2', className)}
      role="timer"
      aria-label={`Noch ${days} Tage, ${hours} Stunden, ${minutes} Minuten`}
    >
      <span className="bc-label bc-label--plain mr-1">{label}</span>
      {parts.map(([value, unit]) => (
        <span key={unit} aria-hidden="true" className={cn('flex items-baseline gap-1 rounded-sm px-2 py-1', tone)}>
          <span className="bc-number text-lg">{value}</span>
          <span className="font-display text-micro font-bold uppercase tracking-[0.12em] opacity-80">{unit}</span>
        </span>
      ))}
    </div>
  );
}
