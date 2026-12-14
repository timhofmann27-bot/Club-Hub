import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowRight,
  Smartphone,
  Download,
  X,
  Check,
  Pin,
  Calendar,
  ChevronRight,
  ChevronLeft,
  User,
  Heart,
  ShieldCheck,
  ShoppingBag,
  MessageSquare,
  Train,
  Wrench,
} from 'lucide-react';

const escapeHtml = (s: string): string => s
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

interface ChatMessage {
  from: 'system' | 'user';
  text: string;
  icon?: React.ReactNode;
  choices?: { label: string; value: string; icon?: React.ReactNode }[];
  preview?: React.ReactNode;
}

interface OnboardingStep {
  id: string;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  messages: ChatMessage[];
}

const AUTO_ADVANCE_MS = 4200;
const FIRST_REVEAL_MS = 250;
const MAX_VISIBLE = 2;

function EventPreview() {
  return (
    <div className="mt-2 rounded-lg overflow-hidden border border-border bg-surface-muted">
      <div className="flex items-center gap-3 p-3">
        <div className="w-12 h-12 shrink-0 bg-surface-elevated rounded-lg flex flex-col items-center justify-center border border-border">
          <span className="text-micro font-bold uppercase text-accent leading-none">JUN</span>
          <span className="text-base font-bold text-text leading-none mt-0.5">28</span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold text-text truncate">Wanderung Schwarzachtal</p>
          <p className="text-micro text-text-dim">14:00 - 4 Zusagen - 2 offen</p>
        </div>
        <div className="flex gap-1">
          <div className="w-7 h-7 rounded-md bg-success/10 border border-success/30 flex items-center justify-center text-success text-micro">Ja</div>
          <div className="w-7 h-7 rounded-md bg-danger/10 border border-danger/30 flex items-center justify-center text-danger text-micro">Nein</div>
        </div>
      </div>
    </div>
  );
}

function SwipePreview() {
  return (
    <div className="mt-2 rounded-lg border border-border bg-surface-muted p-3">
      <div className="flex items-center gap-3 mb-2">
        <div className="w-10 h-10 rounded-lg bg-surface-elevated flex flex-col items-center justify-center border border-border">
          <span className="text-micro font-bold text-accent">JUN</span>
          <span className="text-sm font-bold text-text">28</span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-micro font-bold text-text truncate">Stadtfest Treff</p>
          <p className="text-micro text-text-dim">18:00 - Marktplatz</p>
        </div>
        <span className="text-micro font-black uppercase tracking-wider text-accent bg-accent/10 border border-accent/20 px-2 py-1 rounded-md">Offen</span>
      </div>
      <div className="flex items-center justify-between text-micro font-bold uppercase tracking-wider">
        <span className="text-danger">Links: Nein</span>
        <span className="text-warning">Hoch: Vielleicht</span>
        <span className="text-success">Rechts: Ja</span>
      </div>
    </div>
  );
}

function ProfilePreview() {
  return (
    <div className="mt-2 rounded-lg border border-border bg-surface-muted p-3">
      <div className="flex items-center gap-3 mb-2">
        <div className="w-12 h-12 rounded-full bg-surface-elevated border border-border shrink-0 flex items-center justify-center text-text font-bold text-lg">
          M
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold text-text truncate">Max.Mustermann</p>
          <p className="text-micro text-text-dim">@max - Mitglied seit März 2026</p>
        </div>
        <span className="text-micro font-black uppercase text-accent bg-accent/10 border border-accent/25 px-2 py-0.5 rounded-md">
          Aktiv
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-surface-elevated border border-border p-2">
          <p className="text-micro font-black uppercase tracking-wider text-text-dim">Punkte</p>
          <p className="text-base font-black text-text leading-tight">348</p>
        </div>
        <div className="rounded-lg bg-surface-elevated border border-border p-2">
          <p className="text-micro font-black uppercase tracking-wider text-text-dim">Aktivität</p>
          <p className="text-base font-black text-text leading-tight">245</p>
        </div>
      </div>
    </div>
  );
}

function ShopPreview() {
  return (
    <div className="mt-2 grid grid-cols-2 gap-2">
      <div className="rounded-lg border border-border bg-surface-muted p-2.5">
        <ShieldCheck className="w-5 h-5 text-text-dim mb-1" />
        <p className="text-micro font-black text-text">Waldläufer</p>
        <p className="text-micro text-text-dim">80 Punkte</p>
      </div>
      <div className="rounded-lg border border-border bg-surface-muted p-2.5">
        <User className="w-5 h-5 text-text-dim mb-1" />
        <p className="text-micro font-black text-text">Bundesadler</p>
        <p className="text-micro text-text-dim">350 Punkte</p>
      </div>
    </div>
  );
}

function PinnwandPreview() {
  return (
    <div className="mt-2 rounded-lg border border-border bg-surface-muted p-3">
      <div className="flex items-center gap-2 mb-1.5">
        <div className="w-6 h-6 rounded-full bg-surface-elevated border border-border" />
        <p className="text-micro font-bold text-text">Demo.Konto</p>
        <p className="text-micro text-text-dim">vor 2 Std</p>
      </div>
      <p className="text-micro text-text-muted leading-snug">
        Wer ist Samstag beim Training dabei? Wir treffen uns um 14 Uhr an der Sporthalle.
      </p>
      <div className="flex items-center gap-3 mt-2 text-micro text-text-dim">
        <span>12 Likes</span>
        <span>4 Kommentare</span>
      </div>
    </div>
  );
}

export default function OnboardingWizard({
  isOpen,
  onComplete,
  onClose,
}: {
  isOpen: boolean;
  onComplete: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const [revealed, setRevealed] = useState(0);
  const [pwaInstalled, setPwaInstalled] = useState(false);

  const deferredPromptRef = useRef<any>(null);
  const advanceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.matchMedia('(display-mode: standalone)').matches) setPwaInstalled(true);
    const handler = (e: Event) => {
      e.preventDefault();
      deferredPromptRef.current = e;
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstall = useCallback(async () => {
    const promptEvent = deferredPromptRef.current;
    if (!promptEvent) {
      setPwaInstalled(true);
      return;
    }
    try {
      promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') setPwaInstalled(true);
    } catch {
      setPwaInstalled(true);
    }
    deferredPromptRef.current = null;
  }, []);

  const steps: OnboardingStep[] = useMemo(() => [
    {
      id: 'welcome',
      title: 'Startklar',
      subtitle: 'Kurzer Rundgang',
      icon: <ShieldCheck className="w-5 h-5 text-accent" />,
      messages: [
        { from: 'system', text: 'Dein Account ist eingerichtet.', icon: <ShieldCheck className="w-4 h-4" /> },
        { from: 'system', text: 'Der Rundgang zeigt dir die wichtigsten Bereiche der App in wenigen Schritten.', icon: <MessageSquare className="w-4 h-4" /> },
        { from: 'system', text: 'Du kannst ihn jederzeit überspringen und direkt zum Dashboard gehen.', icon: <ArrowRight className="w-4 h-4" />, choices: [
          { label: 'Weiter', value: 'next', icon: <ArrowRight className="w-3.5 h-3.5" /> },
          { label: 'Später', value: 'skip' },
        ] },
      ],
    },
    {
      id: 'profile',
      title: 'Profil',
      subtitle: 'Daten, Punkte und Darstellung',
      icon: <User className="w-5 h-5 text-accent" />,
      messages: [
        { from: 'system', text: 'Dein Profil ist deine persönliche Übersicht.', icon: <User className="w-4 h-4" /> },
        { from: 'system', text: 'Dort verwaltest du Profilbild, Benutzernamen, Passwort und Kalenderlink.', icon: <Wrench className="w-4 h-4" /> },
        { from: 'system', text: 'Punkte und Auszeichnungen zeigen Aktivität, ohne den Ablauf zu stören.', icon: <User className="w-4 h-4" />, preview: <ProfilePreview />, choices: [
          { label: 'Verstanden', value: 'next' },
        ] },
      ],
    },
    {
      id: 'login',
      title: 'Sicherheit',
      subtitle: 'Angemeldet bleiben, Kontrolle behalten',
      icon: <ShieldCheck className="w-5 h-5 text-accent" />,
      messages: [
        { from: 'system', text: 'Du bleibst 30 Tage angemeldet, solange du dich nicht abmeldest.', icon: <ShieldCheck className="w-4 h-4" /> },
        { from: 'system', text: 'Auf fremden Geräten solltest du dich nach der Nutzung abmelden.', icon: <ShieldCheck className="w-4 h-4" /> },
        { from: 'system', text: 'Dein Passwort kannst du im Profilbereich ändern.', icon: <Wrench className="w-4 h-4" />, choices: [
          { label: 'Alles klar', value: 'next' },
        ] },
      ],
    },
    {
      id: 'aktionen',
      title: 'Aktionen',
      subtitle: 'Finden, zusagen, teilnehmen',
      icon: <Calendar className="w-5 h-5 text-accent" />,
      messages: [
        { from: 'system', text: 'Im Dashboard findest du offene und kommende Aktionen.', icon: <Calendar className="w-4 h-4" />, preview: <EventPreview /> },
        { from: 'system', text: 'Eine Aktion enthält Termin, Treffpunkt, Wetter, Anfahrt, Aufgaben, Umfragen und Chat.', icon: <Calendar className="w-4 h-4" /> },
        { from: 'system', text: 'Bei offenen Einladungen kannst du direkt per Wischgeste antworten.', icon: <ArrowRight className="w-4 h-4" />, preview: <SwipePreview />, choices: [
          { label: 'Weiter', value: 'next' },
        ] },
      ],
    },
    {
      id: 'pinnwand',
      title: 'Pinnwand',
      subtitle: 'Digitales schwarzes Brett',
      icon: <Pin className="w-5 h-5 text-accent" />,
      messages: [
        { from: 'system', text: 'Die Pinnwand ist für kurze Mitteilungen, Rückfragen und Umfragen gedacht.', icon: <Pin className="w-4 h-4" />, preview: <PinnwandPreview /> },
        { from: 'system', text: 'Mitglieder können reagieren und kommentieren, ohne eine Aktion öffnen zu müssen.', icon: <Heart className="w-4 h-4" />, choices: [
          { label: 'Verstanden', value: 'next' },
        ] },
      ],
    },
    {
      id: 'shop',
      title: 'Profilmerkmale',
      subtitle: 'Titel und Darstellung',
      icon: <ShoppingBag className="w-5 h-5 text-accent" />,
      messages: [
        { from: 'system', text: 'Im Shop schaltest du Titel und Darstellungsoptionen für dein Profil frei.', icon: <ShoppingBag className="w-4 h-4" />, preview: <ShopPreview /> },
        { from: 'system', text: 'Die Grundlage sind Punkte aus Aktivität und Teilnahme.', icon: <ShieldCheck className="w-4 h-4" /> },
        { from: 'system', text: 'Den Shop optimieren wir als nächsten eigenen Bereich.', icon: <ShoppingBag className="w-4 h-4" />, choices: [
          { label: 'Weiter', value: 'next' },
        ] },
      ],
    },
    {
      id: 'kalender',
      title: 'Kalender',
      subtitle: 'Termine im Blick behalten',
      icon: <Calendar className="w-5 h-5 text-accent" />,
      messages: [
        { from: 'system', text: 'Im Kalender siehst du alle Aktionen als Monatsübersicht.', icon: <Calendar className="w-4 h-4" /> },
        { from: 'system', text: 'Das Kalender-Abo im Profil übernimmt zugesagte Aktionen in Apple Kalender, Google Kalender oder Outlook.', icon: <Train className="w-4 h-4" /> },
        { from: 'system', text: 'Sagst du ab, verschwindet der Termin wieder aus deinem privaten Feed.', icon: <Check className="w-4 h-4" />, choices: [
          { label: 'Gut zu wissen', value: 'next' },
        ] },
      ],
    },
    {
      id: 'install',
      title: 'App installieren',
      subtitle: 'Direkt auf das Handy',
      icon: <Smartphone className="w-5 h-5 text-accent" />,
      messages: [
        { from: 'system', text: 'Du kannst Vereinsrunde wie eine App auf dem Startbildschirm speichern.', icon: <Smartphone className="w-4 h-4" /> },
        { from: 'system', text: 'So erreichst du Aktionen, Pinnwand und Benachrichtigungen ohne Browser-Umweg.', icon: <Smartphone className="w-4 h-4" /> },
        ...(pwaInstalled
          ? [{ from: 'user' as const, text: 'Bereits installiert.', icon: <Check className="w-4 h-4" /> }]
          : [{ from: 'system' as const, text: 'Tippe auf Installieren, wenn dein Browser es anbietet.', icon: <Download className="w-4 h-4" />, choices: [
            { label: 'Installieren', value: 'install', icon: <Download className="w-3.5 h-3.5" /> },
            { label: 'Später', value: 'next' },
          ] }]),
      ],
    },
    {
      id: 'done',
      title: 'Bereit',
      subtitle: 'Zurück zum Dashboard',
      icon: <Check className="w-5 h-5 text-accent" />,
      messages: [
        { from: 'system', text: 'Der Rundgang ist abgeschlossen.', icon: <Check className="w-4 h-4" /> },
        { from: 'system', text: 'Kurzfassung:\nAktionen: Termine finden und zusagen\nPinnwand: Nachrichten und Umfragen\nProfil: Daten, Punkte und Kalenderlink\nShop: Titel und Darstellung', icon: <MessageSquare className="w-4 h-4" /> },
        { from: 'system', text: 'Oeffne jetzt deine erste Aktion oder gehe direkt ins Dashboard.', icon: <Calendar className="w-4 h-4" />, choices: [
          { label: 'Zum Dashboard', value: 'done', icon: <ChevronRight className="w-3.5 h-3.5" /> },
        ] },
      ],
    },
  ], [pwaInstalled]);

  const current = steps[step];
  const allRevealed = current.messages.slice(0, revealed);
  const windowStart = Math.max(0, allRevealed.length - MAX_VISIBLE);
  const visibleMessages = allRevealed.slice(windowStart);
  const hasMore = revealed < current.messages.length;
  const lastRevealedMsg = revealed > 0 ? current.messages[revealed - 1] : null;
  const lastHasChoices = !!lastRevealedMsg?.choices?.length;

  useEffect(() => {
    if (advanceTimeoutRef.current) {
      clearTimeout(advanceTimeoutRef.current);
      advanceTimeoutRef.current = null;
    }
    if (hasMore && !lastHasChoices) {
      const delay = revealed === 0 ? FIRST_REVEAL_MS : AUTO_ADVANCE_MS;
      advanceTimeoutRef.current = setTimeout(() => {
        setRevealed(r => r + 1);
      }, delay);
    }
    return () => {
      if (advanceTimeoutRef.current) {
        clearTimeout(advanceTimeoutRef.current);
        advanceTimeoutRef.current = null;
      }
    };
  }, [revealed, current.messages, hasMore, lastHasChoices]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [revealed, step, visibleMessages.length]);

  const handleAdvance = useCallback(() => {
    if (advanceTimeoutRef.current) {
      clearTimeout(advanceTimeoutRef.current);
      advanceTimeoutRef.current = null;
    }
    if (hasMore) setRevealed(r => r + 1);
  }, [hasMore]);

  const handleChoice = async (value: string) => {
    if (value === 'skip') { onClose(); return; }
    if (value === 'done') { onComplete(); return; }
    if (value === 'next') {
      setRevealed(0);
      setStep(s => Math.min(s + 1, steps.length - 1));
      return;
    }
    if (value === 'install') {
      await handleInstall();
      setRevealed(0);
      setStep(s => Math.min(s + 1, steps.length - 1));
    }
  };

  const canGoBack = step > 0 && !lastHasChoices;
  const handleBack = () => {
    if (canGoBack) {
      setRevealed(0);
      setStep(s => Math.max(s - 1, 0));
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="absolute inset-0 bg-black/80 backdrop-blur-xl" onClick={onClose} />

          <motion.div
            initial={{ opacity: 0, y: 32 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 32 }}
            className="relative z-10 w-full max-w-lg max-h-[88vh] sm:max-h-[92vh] bg-surface-elevated border border-border sm:rounded-lg rounded-t-lg overflow-hidden shadow-xl flex flex-col"
          >
            <div className="shrink-0 relative overflow-hidden border-b border-border bg-surface-muted">
              <div className="relative px-5 pt-5 pb-4 flex items-start gap-3">
                {canGoBack && (
                  <button
                    onClick={handleBack}
                    className="shrink-0 w-9 h-9 rounded-lg bg-surface-elevated hover:bg-surface-muted border border-border flex items-center justify-center text-text-dim hover:text-text transition-all active:scale-95"
                    aria-label="Zurück"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                )}
                <div className="shrink-0 w-11 h-11 rounded-lg bg-accent/10 border border-accent/25 flex items-center justify-center">
                  {current.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-base font-bold text-text tracking-tight truncate">{current.title}</p>
                  <p className="text-micro text-text-dim font-medium uppercase tracking-wider truncate">{current.subtitle}</p>
                </div>
                <button
                  onClick={onClose}
                  className="shrink-0 w-9 h-9 rounded-lg bg-surface-elevated border border-border flex items-center justify-center text-text-dim hover:text-text transition-all"
                  aria-label="Schliessen"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="relative h-1 bg-surface">
                <motion.div
                  initial={false}
                  animate={{ width: `${((step + (hasMore ? revealed / current.messages.length : 1)) / steps.length) * 100}%` }}
                  transition={{ duration: 0.4, ease: 'easeOut' }}
                  className="absolute inset-y-0 left-0 bg-accent"
                />
              </div>
            </div>

            <div className="shrink-0 flex justify-center gap-1.5 py-2.5 bg-surface-elevated border-b border-border/60">
              {steps.map((s, i) => (
                <div
                  key={s.id}
                  className={`h-1 rounded-full transition-all duration-300 ${
                    i < step ? 'w-4 bg-text-dim/40'
                    : i === step ? 'w-6 bg-accent'
                    : 'w-1.5 bg-border'
                  }`}
                />
              ))}
            </div>

            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto p-4 space-y-3 overscroll-contain bg-surface-elevated"
            >
              <AnimatePresence initial={false}>
                {visibleMessages.map((msg, i) => {
                  if (!msg.text && (!msg.choices || msg.choices.length === 0) && !msg.preview) return null;
                  const isLastRevealed = (windowStart + i) === (revealed - 1);

                  return (
                    <motion.div
                      key={`${step}-${windowStart + i}`}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.25, ease: 'easeOut' }}
                      className={`flex ${msg.from === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div className={`flex gap-2 max-w-[88%] ${msg.from === 'user' ? 'flex-row-reverse' : ''}`}>
                        {msg.from === 'system' && (
                          <div className="w-7 h-7 rounded-lg bg-surface-muted flex items-center justify-center shrink-0 mt-1 text-text-dim border border-border">
                            {msg.icon || <MessageSquare className="w-4 h-4" />}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          {msg.text && (
                            <div
                              className={`px-4 py-2.5 text-sm leading-relaxed rounded-lg border ${
                                msg.from === 'user'
                                  ? 'bg-accent/12 text-text border-accent/20'
                                  : 'bg-surface-muted text-text-muted border-border'
                              }`}
                              dangerouslySetInnerHTML={{ __html: escapeHtml(msg.text).replace(/\n/g, '<br/>') }}
                            />
                          )}
                          {msg.preview && (
                            <motion.div
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: 0.15 }}
                            >
                              {msg.preview}
                            </motion.div>
                          )}
                          {msg.choices && isLastRevealed && (
                            <div className="flex flex-wrap gap-2 mt-2.5">
                              {msg.choices.map((choice) => (
                                <button
                                  key={choice.value}
                                  onClick={() => handleChoice(choice.value)}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-accent hover:bg-accent/90 text-accent-foreground rounded-lg text-xs font-bold uppercase tracking-wider transition-all active:scale-95 border border-accent/30"
                                >
                                  {choice.icon}
                                  <span>{choice.label}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>

              <AnimatePresence>
                {hasMore && !lastHasChoices && revealed > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="flex justify-center pt-1"
                  >
                    <button
                      onClick={handleAdvance}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-muted text-text-dim rounded-lg text-xs font-medium hover:text-text transition-all active:scale-95 border border-border"
                    >
                      Weiter
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="shrink-0 px-4 pb-4 pt-2 text-center bg-surface-elevated border-t border-border">
              <button
                onClick={onComplete}
                className="text-micro text-text-dim hover:text-text transition-colors font-medium"
              >
                Überspringen - direkt zum Dashboard
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
