import React, { useEffect, useRef, useState } from "react";
import { useOutlet, useNavigate, Link, useLocation, useNavigationType, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  MoreHorizontal,
  Plus,
  Menu,
  Search,
  Keyboard,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { EASE, DURATION, SPRING, SPRING_SOFT, useSafeDuration } from "../lib/motion.ts";
import NotificationsMenu from "./NotificationsMenu";
import Breadcrumb from "./Breadcrumb";
import Avatar from "./Avatar";
import { CountBadge } from "./ui/IconButton";
import { useAuth } from "../contexts/AuthContext";
import { SwipeSidebar } from "./SwipeSidebar";
import { useSwipeNavigation } from "../lib/swipeNav";
import SearchSheet from "./SearchSheet";
import EventFormSheet from "./admin/EventFormSheet";
import ClubSetupSheet from "./admin/ClubSetupSheet";
import { usePushRefresh } from "../lib/pushEvents.ts";
import { haptics } from "../lib/haptics";
import { useTodayEventBadge, useNewBoardPostsCount } from "../hooks/useDockBadges";
import { SHORTCUTS_OPEN_EVENT } from "../lib/keyboardShortcuts.tsx";
import { DOCK_NAV_PATHS, desktopNavItems as getDesktopNavItems, isAdminOnlyPath, isNavActive as navActive, navItemsFor } from "../lib/navigation.ts";

// Offene Rückmeldungen als Badge an „Aktionen" — der wichtigste tägliche
// Trigger, einmalig leicht abrufbar (kein Full-Dashboard-Fetch).
function usePendingRsvpCount(enabled: boolean) {
  const [count, setCount] = useState(0);
  const load = React.useCallback(() => {
    if (!enabled) return;
    fetch("/api/public/pending-rsvps", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : { count: 0 }))
      .then((data) => setCount(Number(data?.count) || 0))
      .catch(() => setCount(0));
  }, [enabled]);
  useEffect(() => {
    load();
  }, [load]);
  usePushRefresh(load);
  return count;
}

export default function AdminLayout() {
  const navigate = useNavigate();
  // Seite einfrieren: Die ausblendende alte Seite behält ihren Inhalt.
  // Mit <Outlet /> rendert sie während der Animation schon die neue Route
  // (doppelte Überschriften, doppelt geöffnete Dialoge).
  const outlet = useOutlet();
  const location = useLocation();
  // Native-App-Feeling: PUSH schiebt von rechts rein, zurück (POP) von links.
  const navigationType = useNavigationType();
  const isBack = navigationType === "POP";
  const pageDuration = useSafeDuration(DURATION.fast);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { currentUser, loading, isAdmin } = useAuth();
  // Systemweites Wischen: Reiter bzw. Dock-Bereiche (src/lib/swipeNav.ts)
  const mainRef = useRef<HTMLElement>(null);
  // Bei Wisch-Wechseln animiert die Geste selbst – Seiten-Animation aussetzen
  const [swipeNav, setSwipeNav] = useState(false);
  const swipeNavTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(swipeNavTimer.current), []);
  useSwipeNavigation(mainRef, {
    pathname: location.pathname,
    navigate: (path) => navigate(path),
    openSidebar: () => setIsSidebarOpen(true),
    onRouteSwipe: () => {
      setSwipeNav(true);
      clearTimeout(swipeNavTimer.current);
      swipeNavTimer.current = setTimeout(() => setSwipeNav(false), 700);
    },
    onCommit: () => haptics.lightClick(),
    disabled: isSidebarOpen,
    // <main> existiert erst nach dem Laden → danach neu anhängen
    attachKey: loading,
  });
  const pendingRsvpCount = usePendingRsvpCount(!!currentUser && !isAdmin);
  // Dock-Badges: Punkt auf dem Kalender-Icon, wenn heute was läuft;
  // Zähler auf der Pinnwand für Beiträge seit dem letzten Besuch.
  const hasTodayEvent = useTodayEventBadge(!!currentUser);
  const newBoardPosts = useNewBoardPostsCount(!!currentUser, location.pathname.startsWith("/pinnwand"));

  // Mobile: Bildschirmtastatur erkennen. Sobald sie aufgeht (z. B. beim
  // Erstellen einer Aktion oder Tippen in die Pinnwand), schrumpft der
  // visualViewport — Bottom-Dock und FAB werden ausgeblendet, damit sie
  // Eingabefelder nicht verdecken und über der Tastatur „schweben".
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onViewportChange = () => {
      // iOS-URL-Leiste (~60px) als harmlos einstufen, echte Tastatur (>150px) ausblenden.
      setKeyboardOpen(window.innerHeight - vv.height > 150);
    };
    vv.addEventListener("resize", onViewportChange);
    vv.addEventListener("scroll", onViewportChange);
    onViewportChange();
    return () => {
      vv.removeEventListener("resize", onViewportChange);
      vv.removeEventListener("scroll", onViewportChange);
    };
  }, []);

  // „Neue Aktion“: ein Formular für die ganze App. Öffnet über den Knopf
  // unten rechts oder per ?new=event (z. B. „Neu“ in der Orga-Übersicht).
  const [searchParams, setSearchParams] = useSearchParams();
  const [newEventOpen, setNewEventOpen] = useState(false);
  useEffect(() => {
    if (searchParams.get("new") !== "event" || !isAdmin) return;
    setNewEventOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete("new");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, isAdmin]);

  // Redirect members away from admin-only sections (Defense in Depth) and unauthenticated users to login
  useEffect(() => {
    if (loading) return;
    if (!currentUser) {
      navigate("/login", { replace: true });
      return;
    }

    // Member-User: niemals in Verwaltungsbereiche lassen (Liste: src/lib/navigation.ts).
    // /persons selbst hat eine Mitglieder-Ansicht (API /api/public/members).
    if (currentUser.role === "member" && isAdminOnlyPath(location.pathname)) {
      console.warn(`[AdminLayout] Blocked member from admin path: ${location.pathname}`);
      toast.error("Kein Zugriff auf den Verwaltungsbereich", { id: "admin-only" });
      navigate("/", { replace: true });
    }
  }, [loading, currentUser, location.pathname, navigate]);

  if (loading)
    return (
      <div className="flex min-h-dvh items-center justify-center bg-surface" role="status" aria-label="Lade App">
        <span className="bc-label">Lädt …</span>
      </div>
    );

  // Navigation aus einer Quelle (src/lib/navigation.ts). Desktop zeigt die
  // markierten Hauptziele, das Handy-Dock die drei Kernaufgaben; alles
  // andere liegt im Seitenmenü „Mehr“.
  const desktopNavItems = getDesktopNavItems(isAdmin);
  const mobileNavItems = DOCK_NAV_PATHS
    .map((path) => navItemsFor(isAdmin).find((item) => item.path === path))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  const isNavActive = (path: string) => navActive(path, location.pathname);
  // „Mehr" leuchtet, sobald man in einem Bereich außerhalb des Docks ist
  const moreActive = !mobileNavItems.some((item) => isNavActive(item.path));

  const dockBadge = (path: string) => {
    if (path === "/" && pendingRsvpCount > 0) return pendingRsvpCount;
    if (path === "/pinnwand" && newBoardPosts > 0) return newBoardPosts;
    return 0;
  };

  return (
    <div className="ember-ambient flex min-h-dvh flex-col text-text">
      <header className="sticky top-0 z-50 border-b border-border bg-surface-muted/95 pt-safe backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-2 px-[var(--page-gutter)] sm:h-[72px]">
          <div className="flex min-w-0 items-center gap-1 sm:gap-3">
            <button
              onClick={() => setIsSidebarOpen(true)}
              className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-surface-elevated hover:text-text active:scale-95 lg:hidden"
              aria-label="Menü öffnen"
            >
              <Menu className="h-6 w-6" />
            </button>
            <Link to="/" className="flex min-h-11 min-w-0 items-center gap-2.5" aria-label="Club-Hub Startseite">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border-strong bg-surface sm:h-11 sm:w-11">
                <img
                  src="/jt-logo.webp"
                  alt=""
                  width="44"
                  height="44"
                  loading="eager"
                  decoding="async"
                  className="h-9 w-9 sm:h-10 sm:w-10"
                  onError={(e) => { (e.currentTarget as HTMLImageElement).src = '/jt-logo-256.png'; }}
                />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="bc-headline truncate text-xl text-text sm:text-[1.375rem]">Club-Hub</span>
              </span>
            </Link>
            <nav className="ml-4 hidden items-center gap-1 border-l border-border pl-4 lg:flex" aria-label="Hauptnavigation">
              <button
                onClick={() => setIsSidebarOpen(true)}
                className="flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-semibold text-text-dim transition-colors hover:bg-surface-elevated hover:text-text"
              >
                <Menu className="h-4 w-4" />
                <span>Menü</span>
              </button>
              {desktopNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = isNavActive(item.path);
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    aria-current={isActive ? "page" : undefined}
                    className={`relative flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-semibold transition-colors ${isActive ? "bg-accent-muted text-accent" : "text-text-dim hover:bg-surface-elevated hover:text-text"}`}
                  >
                    <Icon className={`h-4 w-4 ${isActive ? "text-accent" : ""}`} />
                    <span>{item.label}</span>
                    {dockBadge(item.path) > 0 && <CountBadge value={dockBadge(item.path)} />}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
            {currentUser && (
              <button
                type="button"
                onClick={() => navigate('/profil')}
                className="group flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md transition-colors hover:bg-surface-elevated md:justify-start md:border md:border-border md:bg-surface-muted md:pl-1.5 md:pr-2.5"
                title={`Mein Profil · ${currentUser.coins ?? 0} Punkte`}
                aria-label={`Mein Profil, ${currentUser.coins ?? 0} Punkte`}
              >
                <Avatar
                  name={currentUser.username}
                  avatarUrl={currentUser.avatar_url}
                  size="sm"
                  className="h-7 w-7 text-micro"
                />
                <span className="hidden items-baseline gap-1.5 md:flex">
                  <span className="bc-number text-sm text-text">{currentUser.coins ?? 0}</span>
                  <span className="font-display text-micro font-bold uppercase tracking-[0.1em] text-text-dim">Pkt.</span>
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => { haptics.lightClick(); setSearchOpen(true); }}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-surface-elevated hover:text-text active:scale-95"
              aria-label="Suchen"
              title="Suchen"
            >
              <Search className="h-5 w-5" />
            </button>
            <NotificationsMenu apiPrefix={isAdmin ? "/api/admin" : "/api/public"} />
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent(SHORTCUTS_OPEN_EVENT))}
              className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-surface-elevated hover:text-text md:flex"
              title="Tastatur-Shortcuts (Shift + ?)"
              aria-label="Tastatur-Shortcuts anzeigen"
            >
              <Keyboard className="h-5 w-5" />
            </button>
          </div>
        </div>
      </header>

      <Breadcrumb />

      <main ref={mainRef} className="relative mx-auto h-full w-full max-w-[1440px] flex-1 touch-pan-y px-[var(--page-gutter)] pb-[calc(var(--app-dock-h)+2rem)] pt-5 sm:pt-8 lg:pb-12">
        <AnimatePresence mode="popLayout" initial={false} custom={swipeNav}>
          <motion.div
            key={location.pathname}
            custom={swipeNav}
            variants={{
              enter: (s: boolean) => (s ? { opacity: 1, x: 0 } : { opacity: 0, x: isBack ? -16 : 16 }),
              center: { opacity: 1, x: 0 },
              leave: (s: boolean) =>
                s ? { opacity: 0, x: 0, transition: { duration: 0 } } : { opacity: 0, x: isBack ? 16 : -16 },
            }}
            initial="enter"
            animate="center"
            exit="leave"
            transition={{ duration: pageDuration, ease: EASE }}
            className="h-full"
          >
            {outlet}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Bottom-Dock: flache Tab-Leiste am unteren Rand (wie native Apps).
          Aktiver Bereich: Icon + Label in Akzentfarbe, Balken oben.
          Bei offener Bildschirmtastatur weggeschoben. */}
      <nav
        aria-label="Schnellnavigation"
        className={`fixed inset-x-0 bottom-0 z-50 border-t border-border-strong bg-surface-muted/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl transition-transform duration-300 ease-out lg:hidden ${keyboardOpen ? "pointer-events-none translate-y-full" : "translate-y-0"}`}
      >
        <div className="mx-auto flex h-14 max-w-lg items-stretch">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = isNavActive(item.path);
            const badge = dockBadge(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={() => haptics.lightClick()}
                aria-current={isActive ? "page" : undefined}
                className={`relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 transition-colors active:scale-95 ${isActive ? "text-accent" : "text-text-dim hover:text-text"}`}
              >
                {isActive && (
                  <motion.span layoutId="dock-indicator" transition={SPRING} className="absolute inset-x-5 top-0 h-[3px] rounded-b-xs bg-accent" aria-hidden="true" />
                )}
                <span className="relative">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {badge > 0 && <CountBadge value={badge} className="absolute -right-3 -top-2" />}
                  {hasTodayEvent && item.path === "/kalender" && (
                    <span className="absolute -right-1.5 -top-1 h-2.5 w-2.5 rounded-full bg-accent text-accent ring-2 ring-surface-muted animate-live" aria-hidden="true" />
                  )}
                </span>
                <span className="text-micro font-semibold leading-none">{item.label}</span>
                {hasTodayEvent && item.path === "/kalender" && <span className="sr-only">Heute findet eine Aktion statt</span>}
                {badge > 0 && <span className="sr-only">{badge} neu</span>}
              </Link>
            );
          })}
          <button
            onClick={() => { haptics.lightClick(); setIsSidebarOpen(true); }}
            className={`relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 transition-colors active:scale-95 ${moreActive ? "text-accent" : "text-text-dim hover:text-text"}`}
            aria-label="Weitere Bereiche öffnen"
          >
            {moreActive && (
              <motion.span layoutId="dock-indicator" transition={SPRING} className="absolute inset-x-5 top-0 h-[3px] rounded-b-xs bg-accent" aria-hidden="true" />
            )}
            <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
            <span className="text-micro font-semibold leading-none">Mehr</span>
          </button>
        </div>
      </nav>

      {/* Admin-Schnellaktion: neue Aktion – nur wo man Aktionen plant
          (Aktionen, Kalender, Orga-Übersicht); sonst verdeckt sie Listen-Aktionen. */}
      {isAdmin && (location.pathname === '/' || location.pathname === '/kalender' || location.pathname === '/orga') && (
        <motion.button
          type="button"
          onClick={() => { haptics.lightClick(); setNewEventOpen(true); }}
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ ...SPRING_SOFT, delay: 0.4 }}
          whileTap={{ scale: 0.95 }}
          aria-label="Neue Aktion erstellen"
          title="Neue Aktion erstellen"
          className={`group fixed bottom-[calc(var(--app-dock-h)+0.75rem)] right-4 z-[45] transition-[opacity,transform] duration-300 ease-out lg:bottom-10 lg:right-10 ${keyboardOpen ? "pointer-events-none translate-y-10 opacity-0" : "translate-y-0 opacity-100"}`}
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-lg bg-accent text-accent-foreground shadow-glow transition-colors hover:bg-accent-hover sm:h-16 sm:w-16">
            <Plus className="h-7 w-7" strokeWidth={2.5} />
          </span>
          <span className="pointer-events-none absolute right-full top-1/2 mr-3 hidden -translate-y-1/2 translate-x-2 whitespace-nowrap rounded-md border border-border-strong bg-surface-elevated px-3 py-1.5 font-display text-micro font-bold uppercase tracking-[0.12em] text-text opacity-0 shadow-overlay transition-all group-hover:translate-x-0 group-hover:opacity-100 sm:block">
            Neue Aktion
          </span>
        </motion.button>
      )}
      {isAdmin && <EventFormSheet isOpen={newEventOpen} event={null} onClose={() => setNewEventOpen(false)} />}
      {isAdmin && location.pathname === '/' && <ClubSetupSheet />}
      <SearchSheet isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
      <SwipeSidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
    </div>
  );
}
