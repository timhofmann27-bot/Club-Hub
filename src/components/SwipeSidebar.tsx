import { useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Check, LogOut, Plus, UserPlus, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { cn } from '../lib/utils';
import { isNavActive, navSections } from '../lib/navigation.ts';
import { storeTeam } from '../lib/teamSelection.ts';

interface SwipeSidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * „Mehr"-Menü (Swipe-Sidebar) im Broadcast-Stil: Senderlogo oben,
 * Bereiche als Mikro-Label-Sektionen, aktiver Eintrag mit Akzentbalken.
 */
export function SwipeSidebar({ isOpen, onClose }: SwipeSidebarProps) {
  const { isAdmin, currentUser, logout, team, teams, canCreateTeam } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = async () => {
    await logout();
    onClose();
    navigate('/login');
  };

  // Teamwechsel lädt die App neu: alle Caches, Offline-Warteschlangen und
  // Seiteninhalte hängen am Team (src/lib/teamSelection.ts).
  const switchTeam = (id: string) => {
    if (id === team?.id) {
      onClose();
      return;
    }
    storeTeam(id);
    onClose();
    window.location.assign('/');
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    // Scroll-Sperre: vorherigen Wert wiederherstellen — früher wurde hart
    // 'auto' gesetzt, das hob body{overflow-x:hidden} app-weit auf und
    // Seiten wackelten seitlich.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleEsc);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  const sections = navSections(isAdmin);
  const isActive = (path: string) => isNavActive(path, location.pathname);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[60] bg-black/35"
            aria-hidden="true"
          />

          <motion.nav
            aria-label="Hauptmenü"
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.2}
            onDragEnd={(_, { offset, velocity }) => {
              if (offset.x < -100 || velocity.x < -500) onClose();
            }}
            className="fixed inset-y-0 left-0 z-[70] flex w-[86vw] max-w-80 flex-col border-r border-border-strong bg-surface-muted pt-safe pb-safe shadow-overlay"
          >
            {/* Senderlogo */}
            <div className="flex h-16 items-center justify-between gap-2 border-b border-border px-4">
              <Link to="/" onClick={onClose} className="flex min-h-11 items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center">
                  <img
                    src="/jt-logo.webp"
                    alt=""
                    className="h-full w-full"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).src = '/jt-logo-256.png'; }}
                  />
                </span>
                <span className="flex flex-col">
                  <span className="bc-headline text-xl text-text">Club-Hub</span>
                </span>
              </Link>
              <button
                onClick={onClose}
                className="flex h-11 w-11 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-surface-elevated hover:text-text active:scale-95"
                aria-label="Menü schließen"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="hide-scrollbar flex-1 space-y-6 overflow-y-auto px-3 py-5">
              <div>
                <p className="bc-label mb-2 px-2">Team</p>
                <div className="rounded-md border border-border bg-surface-elevated/70 p-2">
                  <p className="truncate px-1 pb-1 text-sm font-bold text-text">{team?.name || 'Mein Team'}</p>
                  {teams.length > 1 && (
                    <ul className="mb-1 space-y-0.5">
                      {teams.map((t) => {
                        const active = t.id === team?.id;
                        return (
                          <li key={t.id}>
                            <button
                              type="button"
                              onClick={() => switchTeam(t.id)}
                              aria-current={active ? 'true' : undefined}
                              className={cn(
                                'flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm font-semibold transition-colors',
                                active ? 'bg-accent-muted text-accent' : 'text-text-muted hover:bg-surface-elevated hover:text-text',
                              )}
                            >
                              <span className="min-w-0 flex-1 truncate">{t.name || `Team ${t.id}`}</span>
                              <span className="shrink-0 font-display text-micro font-bold uppercase tracking-[0.08em] text-text-dim">
                                {t.role === 'admin' ? 'Admin' : 'Mitglied'}
                              </span>
                              {active && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <div className={cn('grid gap-0.5', teams.length > 1 && 'border-t border-border pt-1')}>
                    <Link
                      to="/beitreten"
                      onClick={onClose}
                      className="flex min-h-11 items-center gap-2 rounded-md px-2 text-sm font-semibold text-text-muted transition-colors hover:bg-surface-elevated hover:text-text"
                    >
                      <UserPlus className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />
                      Team beitreten
                    </Link>
                    {canCreateTeam && (
                      <Link
                        to="/team-gruenden"
                        onClick={onClose}
                        className="flex min-h-11 items-center gap-2 rounded-md px-2 text-sm font-semibold text-text-muted transition-colors hover:bg-surface-elevated hover:text-text"
                      >
                        <Plus className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />
                        Team gründen
                      </Link>
                    )}
                  </div>
                </div>
              </div>

              {sections.map((section) => (
                <div key={section.title}>
                  <p className="bc-label mb-2 px-2">{section.title}</p>
                  <ul className="space-y-0.5">
                    {section.items.map((item) => {
                      const active = isActive(item.path);
                      const Icon = item.icon;
                      return (
                        <li key={item.path}>
                          <Link
                            to={item.path}
                            onClick={onClose}
                            aria-current={active ? 'page' : undefined}
                            className={cn(
                              'relative flex min-h-11 items-center gap-3 rounded-md px-3 text-[0.9375rem] font-semibold transition-colors',
                              active
                                ? 'bg-accent-muted text-accent'
                                : 'text-text-muted hover:bg-surface-elevated hover:text-text',
                            )}
                          >
                            <Icon className={cn('h-5 w-5 shrink-0', active ? 'text-accent' : 'text-text-dim')} aria-hidden="true" />
                            {item.label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}

            </div>

            <div className="border-t border-border p-3">
              <div className="mb-2 px-2">
                <p className="truncate text-sm font-bold text-text">{currentUser?.username || 'Account'}</p>
                <p className="font-display text-micro font-bold uppercase tracking-[0.14em] text-text-dim">{isAdmin ? 'Verwaltung' : 'Mitglied'} · angemeldet</p>
              </div>
              <button
                onClick={handleLogout}
                className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-sm font-bold text-text-dim transition-colors hover:bg-danger/10 hover:text-danger active:scale-[0.98]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Abmelden
              </button>
            </div>
          </motion.nav>
        </>
      )}
    </AnimatePresence>
  );
}
