import { Toaster } from 'react-hot-toast';

/**
 * Gemeinsame Toast-Optik für App und Login-Bundle.
 * (Vorher hatte nur App.tsx einen <Toaster/> — auf /login, das als eigener
 * Entry ausgeliefert wird, waren alle Fehlermeldungen unsichtbar.)
 */
export default function AppToaster({ withDock = true }: { withDock?: boolean }) {
  return (
    <Toaster
      position="bottom-center"
      containerStyle={{
        zIndex: 200,
        bottom: withDock ? 'calc(var(--app-dock-h, 5rem) + 0.75rem)' : 'calc(env(safe-area-inset-bottom, 0px) + 1rem)',
      }}
      toastOptions={{
        duration: 4000,
        style: {
          background: 'var(--color-surface-elevated)',
          color: 'var(--color-text)',
          border: '1px solid var(--color-border-strong)',
          borderLeft: '3px solid var(--color-accent)',
          borderRadius: '0.5rem',
          fontSize: '14px',
          fontWeight: '600',
          boxShadow: 'var(--shadow-overlay)',
          maxWidth: '26rem',
        },
        success: {
          iconTheme: { primary: 'var(--color-success)', secondary: 'var(--color-on-success)' },
          style: { borderLeft: '3px solid var(--color-success)' },
        },
        error: {
          iconTheme: { primary: 'var(--color-danger)', secondary: 'var(--color-on-danger)' },
          style: { borderLeft: '3px solid var(--color-danger)' },
        },
      }}
    />
  );
}
