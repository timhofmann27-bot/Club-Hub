import type { LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import Panel from './Panel';
import { cn } from '../../lib/utils';

/**
 * Zustandskarte für Ganzseiten-Ergebnisse (Check-in, Rückmeldung gespeichert,
 * Anfrage gesendet, Link ungültig): Symbol, Eyebrow, Headline (h1) und Inhalt.
 * Das Symbol steht über dem Titel, damit lange Wörter nicht getrennt werden.
 */
export const STATUS_CARD_TONE = {
  neutral: { text: 'text-accent', ring: 'border-border-strong bg-surface-elevated' },
  success: { text: 'text-success', ring: 'border-success/45 bg-success/12' },
  warning: { text: 'text-warning', ring: 'border-warning/45 bg-warning/12' },
  danger: { text: 'text-danger', ring: 'border-danger/45 bg-danger/12' },
} as const;

export default function StatusCard({
  tone,
  icon: Icon,
  spin,
  eyebrow,
  title,
  children,
  as: Heading = 'h1',
}: {
  tone: keyof typeof STATUS_CARD_TONE;
  icon: LucideIcon;
  spin?: boolean;
  eyebrow: string;
  title: string;
  children?: React.ReactNode;
  /** Überschrift-Ebene; Standard h1 (Ganzseiten-Zustand) */
  as?: 'h1' | 'h2';
}) {
  const t = STATUS_CARD_TONE[tone];
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -16 }}
      transition={{ type: 'spring', damping: 26, stiffness: 240 }}
    >
      <Panel
        tone={tone === 'neutral' ? 'default' : tone}
        bar={tone === 'neutral' ? 'accent' : tone}
        padding="lg"
        aria-live="polite"
      >
        <div className="space-y-5">
          <div>
            <span className={cn('mb-4 flex h-14 w-14 items-center justify-center rounded-lg border', t.ring)}>
              <Icon className={cn('h-7 w-7', t.text, spin && 'animate-spin')} aria-hidden="true" />
            </span>
            <p className={cn('bc-label mb-1.5', t.text)}>{eyebrow}</p>
            <Heading className="bc-headline text-[1.75rem] text-text [hyphens:manual]">{title}</Heading>
          </div>
          {children}
        </div>
      </Panel>
    </motion.div>
  );
}
