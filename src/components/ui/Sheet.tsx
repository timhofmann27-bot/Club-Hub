import React, { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { EASE, DURATION, SPRING_SOFT } from '../../lib/motion.ts';

type SheetPosition = 'bottom' | 'center';

interface SheetProps {
  isOpen: boolean;
  onClose: () => void;
  /** 'bottom' = Mobile-Sheet (slidet hoch, Drag-to-close), 'center' = Modal. */
  position?: SheetPosition;
  /** Bottom-Sheets zentrieren sich ab sm (Desktop) — wie das Event-Modal. */
  desktopCenter?: boolean;
  title?: React.ReactNode;
  /** Escape/Backdrop/Close sperren (z. B. während laufendem Submit). */
  lockClose?: boolean;
  closeIcon?: React.ReactNode;
  /** Zusätzliche Panel-Klassen (Padding/BG) — mergt per twMerge. */
  panelClassName?: string;
  children: React.ReactNode;
}

/**
 * Einheitliches Overlay-Primitiv (Mobile-Plan 2.1).
 *
 * Bottom-Sheets und zentrierte Modals teilen sich Backdrop, Animation,
 * Escape-Handling, Scroll-Lock und Aria-Rollen — damit sich alle Overlays
 * der App identisch verhalten und anfühlen.
 */
export default function Sheet({
  isOpen,
  onClose,
  position = 'bottom',
  desktopCenter = false,
  title,
  lockClose = false,
  closeIcon,
  panelClassName,
  children,
}: SheetProps) {
  // Escape + Scroll-Lock, konsistent für alle Overlays.
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !lockClose) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, lockClose, onClose]);

  const isBottom = position === 'bottom';
  const titleId = useId();

  // Portal an <body>: sonst landen Sheets im Stacking-Context der
  // Seitenübergänge und das Dock (z-50) malt über sie.
  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          className={cn(
            'fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm',
            isBottom
              ? cn('flex items-end justify-center', desktopCenter && 'sm:items-center')
              : 'flex items-center justify-center p-6'
          )}
          onClick={() => { if (!lockClose) onClose(); }}
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? titleId : undefined}
        >
          <motion.div
            initial={isBottom ? { y: '100%' } : { opacity: 0, y: 20 }}
            animate={isBottom ? { y: 0 } : { opacity: 1, y: 0 }}
            exit={isBottom ? { y: '100%' } : { opacity: 0, y: 10 }}
            transition={isBottom ? SPRING_SOFT : { duration: DURATION.fast, ease: EASE }}
            drag={isBottom ? 'y' : false}
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.75 }}
            onDragEnd={(_, info) => {
              if (!lockClose && (info.velocity.y > 350 || info.offset.y > 150)) onClose();
            }}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'relative flex max-h-[90dvh] flex-col overflow-hidden border-border-strong bg-surface-muted shadow-overlay',
              isBottom
                ? cn(
                    'w-full rounded-t-xl border-t px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)]',
                    desktopCenter
                      ? 'sm:max-w-lg sm:rounded-xl sm:border'
                      : 'sm:max-w-lg sm:mx-auto sm:rounded-xl sm:border'
                  )
                : 'w-full max-w-sm rounded-xl border p-5',
              panelClassName
            )}
          >
            {isBottom && (
              <div
                className="mx-auto flex h-11 w-full shrink-0 items-center justify-center sm:hidden"
                aria-hidden="true"
              >
                <div className="h-1 w-12 rounded-full bg-border-strong" />
              </div>
            )}
            {title && (
              <div className="mb-4 flex shrink-0 items-center justify-between gap-3 border-b border-border pb-3">
                <div id={titleId} className="min-w-0 font-display text-lg font-bold leading-tight text-text">{title}</div>
                <button
                  type="button"
                  onClick={() => { if (!lockClose) onClose(); }}
                  disabled={lockClose}
                  aria-label="Schließen"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface-elevated text-text-dim transition-colors hover:text-text active:scale-95 disabled:cursor-not-allowed disabled:opacity-30"
                >
                  {closeIcon ?? <X className="h-5 w-5" />}
                </button>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-swipe-ignore>
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
