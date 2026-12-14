import { useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { triggerHaptic } from './haptics';
import { navShortcuts } from './navigation.ts';
import { useAuth } from '../contexts/AuthContext';

export const SHORTCUTS_OPEN_EVENT = 'club-hub:shortcuts-open';
export const NOTIFICATIONS_OPEN_EVENT = 'club-hub:notifications-open';

interface Shortcut {
  key: string;
  handler: () => void;
  description: string;
  category: 'navigation' | 'actions' | 'global';
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
}

// Feste Kürzel; die Navigations-Kürzel kommen rollenabhängig aus
// src/lib/navigation.ts (z. B. „o“ → Orga-Übersicht nur für Admins).
const fixedShortcuts: Shortcut[] = [
  { key: 'n', handler: () => {}, description: 'Benachrichtigungen öffnen', category: 'actions' },
  { key: '?', handler: () => {}, description: 'Tastatur-Shortcuts anzeigen', category: 'global', shift: true },
  { key: 'Escape', handler: () => {}, description: 'Modal/Menü schließen', category: 'global' },
];

function shortcutsFor(isAdmin: boolean): Shortcut[] {
  const nav = navShortcuts(isAdmin).map<Shortcut>((s) => ({
    key: s.key,
    handler: () => {},
    description: s.label,
    category: 'navigation',
  }));
  return [...nav, ...fixedShortcuts];
}

export function useKeyboardShortcuts() {
  const navigate = useNavigate();

  const { isAdmin } = useAuth();

  const handleShortcut = useCallback((key: string) => {
    if (key === 'n') {
      triggerHaptic(12);
      window.dispatchEvent(new CustomEvent(NOTIFICATIONS_OPEN_EVENT));
      return true;
    }
    const target = navShortcuts(isAdmin).find((s) => s.key === key);
    if (!target) return false;
    triggerHaptic(12);
    navigate(target.path);
    return true;
  }, [navigate, isAdmin]);

  useEffect(() => {
    // Mobile/Touch-Geräte: Tastatur-Shortcuts deaktivieren. Sie würden nur
    // stören (IME, versehentliche Navigation) und sind ohne Hardware-Tastatur
    // sinnlos — der ?-Button für die Hilfe ist ohnehin nur im Desktop-Header.
    if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches) {
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        return;
      }

      if (!e.ctrlKey && !e.altKey && !e.metaKey) {
        const key = e.key.toLowerCase();
        if (!e.shiftKey && handleShortcut(key)) {
          e.preventDefault();
        }

        if (e.shiftKey && key === '/') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent(SHORTCUTS_OPEN_EVENT));
        }
      }

      if (e.key === 'Escape') {
        document.dispatchEvent(new CustomEvent('close-modals'));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleShortcut]);
}

export function getShortcuts(isAdmin = false) {
  return shortcutsFor(isAdmin);
}

export function ShortcutsModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { isAdmin } = useAuth();
  if (!isOpen) return null;
  const shortcuts = shortcutsFor(isAdmin);

  const categories: Array<'global' | 'navigation' | 'actions'> = ['global', 'navigation', 'actions'];

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-title"
    >
      <div
        className="bc-panel bc-panel--raised max-h-[80dvh] w-full max-w-2xl overflow-y-auto p-6 shadow-overlay sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-6">
          <div>
            <p className="bc-label mb-1">Bedienung</p>
            <h2 id="shortcuts-title" className="font-display text-2xl font-bold">
              Tastatur-Shortcuts
            </h2>
          </div>
          <button
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-surface hover:text-text"
            aria-label="Schließen"
          >
            <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="space-y-6">
          {categories.map((category) => {
            const categoryShortcuts = shortcuts.filter((s) => s.category === category);
            if (categoryShortcuts.length === 0) return null;

            return (
              <div key={category}>
                <h3 className="bc-label bc-label--plain mb-3">
                  {category === 'global' ? 'Global' : category === 'navigation' ? 'Navigation' : 'Aktionen'}
                </h3>
                <div className="space-y-2">
                  {categoryShortcuts.map((shortcut) => (
                    <div
                      key={shortcut.key}
                      className="flex items-center justify-between rounded-md border border-border bg-surface-muted p-3"
                    >
                      <span className="text-text-muted">{shortcut.description}</span>
                      <kbd className="rounded-sm border border-border-strong bg-surface-elevated px-2.5 py-1 font-mono text-sm text-text">
                        {shortcut.shift && 'Shift + '}
                        {shortcut.key === ' ' ? 'Space' : shortcut.key.toUpperCase()}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-6 border-t border-border pt-6">
          <p className="text-center text-sm text-text-dim">
            Drücke <kbd className="rounded-xs border border-border-strong bg-surface-elevated px-2 py-0.5 font-mono text-text">?</kbd>, um diese Hilfe jederzeit zu öffnen
          </p>
        </div>
      </div>
    </div>
  );
}
