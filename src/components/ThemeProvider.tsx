import { useEffect } from 'react';
import { syncThemeColorMeta } from '../lib/shopTheme.ts';

/** Synchronisiert die Browserleiste mit der geladenen Palette. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    syncThemeColorMeta();
  }, []);

  return <>{children}</>;
}
