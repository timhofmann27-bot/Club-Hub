import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Download, X, Share, PlusSquare } from 'lucide-react';
import Button from './ui/Button';
import { motion, AnimatePresence } from 'motion/react';

// Extends Window to support the beforeinstallprompt event.
interface BeforeInstallPromptEvent extends Event {
  readonly platforms: Array<string>;
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed',
    platform: string
  }>;
  prompt(): Promise<void>;
}

export default function InstallAppBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  // Die Download-Seite erklärt die Installation bereits – ein zweiter
  // Installationshinweis würde dort nur den APK-Knopf überdecken.
  const { pathname } = useLocation();

  useEffect(() => {
    // Check if app is already installed/running in standalone mode
    const isStandaloneMode = window.matchMedia('(display-mode: standalone)').matches || 
                             (window.navigator as any).standalone || 
                             document.referrer.includes('android-app://');
    setIsStandalone(isStandaloneMode);

    if (isStandaloneMode) return;

    // Detect iOS
    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIOSDevice = /iphone|ipad|ipod/.test(userAgent);
    setIsIOS(isIOSDevice);

    if (isIOSDevice) {
      // Show prompt automatically for iOS a few seconds after loading
      const timer = setTimeout(() => {
        const hasSeenPrompt = sessionStorage.getItem('pwa_prompt_seen');
        if (!hasSeenPrompt) {
          setShowPrompt(true);
        }
      }, 3000);
      return () => clearTimeout(timer);
    }

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      // Wait a moment so it isn't completely jarring, or show immediately
      const hasSeenPrompt = sessionStorage.getItem('pwa_prompt_seen');
      if (!hasSeenPrompt) {
        setShowPrompt(true);
      }
    };

    window.addEventListener('beforeinstallprompt', handler);

    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
    };
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setShowPrompt(false);
      }
      setDeferredPrompt(null);
    }
  };

  const handleClose = () => {
    setShowPrompt(false);
    sessionStorage.setItem('pwa_prompt_seen', 'true');
  };

  if (isStandalone || !showPrompt || pathname === '/download') return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 40 }}
        role="dialog"
        aria-labelledby="install-banner-title"
        className="bc-panel bc-panel--raised bc-accent-bar fixed inset-x-3 bottom-[calc(var(--app-dock-h)+0.75rem)] z-[55] p-4 text-text shadow-overlay sm:inset-x-auto sm:right-6 sm:w-96 lg:bottom-6"
      >
        <button
          onClick={handleClose}
          aria-label="Installationshinweis schließen"
          className="absolute right-1.5 top-1.5 flex h-11 w-11 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-surface hover:text-text"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex items-start gap-3 pr-10">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-accent/12 text-accent">
            <Download className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="bc-label mb-1">Tipp</p>
            <h3 id="install-banner-title" className="font-display text-lg font-bold leading-tight">App installieren</h3>
            <p className="mt-1 text-sm leading-relaxed text-text-muted">
              Füge Vereinsrunde zum Startbildschirm hinzu — Vollbild und offline nutzbar.
            </p>
          </div>
        </div>

        <div className="mt-4">
          {!isIOS ? (
            <Button onClick={handleInstallClick} icon={Download} block>
              Jetzt installieren
            </Button>
          ) : (
            <ol className="list-decimal space-y-2 rounded-md border border-border bg-surface p-4 pl-8 text-sm leading-relaxed text-text-muted">
              <li>Tippe unten auf Teilen <Share className="mb-0.5 inline h-4 w-4" aria-hidden="true" /></li>
              <li>
                Wähle <span className="rounded-xs bg-surface-elevated px-1.5 py-0.5 font-semibold text-text">Zum Home-Bildschirm <PlusSquare className="mb-0.5 inline h-4 w-4" aria-hidden="true" /></span>
              </li>
            </ol>
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
