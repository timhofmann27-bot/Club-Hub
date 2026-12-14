import { useState, useEffect } from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { usePendingOfflineCount } from '../../lib/offlineStatus.ts';

export function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const pending = usePendingOfflineCount();

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return (
    <AnimatePresence>
      {isOffline && (
        <motion.div
          initial={{ opacity: 0, y: -50 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -50 }}
          className="fixed inset-x-0 top-0 z-[100] border-b border-black/20 bg-warning px-4 pb-3 pt-[max(env(safe-area-inset-top),0.75rem)] text-center text-sm font-semibold text-on-warning"
          role="alert"
        >
          <div className="flex items-center justify-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>Keine Verbindung. App läuft im Offline-Modus.</span>
          </div>
          {pending > 0 && (
            <div className="mt-1 text-xs font-medium opacity-90">
              {pending} {pending === 1 ? 'Änderung wird' : 'Änderungen werden'} nachgereicht, sobald du online bist.
            </div>
          )}
        </motion.div>
      )}

      {!isOffline && pending > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -50 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -50 }}
          className="fixed inset-x-0 top-0 z-[100] border-b border-warning/40 bg-surface-elevated px-4 pb-3 pt-[max(env(safe-area-inset-top),0.75rem)] text-center text-sm font-semibold text-warning"
          role="status"
        >
          <div className="flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 shrink-0" />
            <span>{pending} {pending === 1 ? 'Änderung wird' : 'Änderungen werden'} synchronisiert…</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
