import { useEffect, useRef } from 'react';

/**
 * Systemweites Wischen zum Navigieren (Handy):
 * - Seiten mit Haupt-Reitern (`<Tabs swipeable>`) → nächster/vorheriger Reiter.
 * - Am ersten/letzten Reiter bzw. ohne Reiter auf einer Dock-Seite → nächster
 *   Dock-Bereich (Aktionen ↔ Kalender ↔ Pinnwand).
 * - Der Inhalt folgt dem Finger, rastet ein oder federt zurück.
 * - Vom linken Rand bleibt die Zurück-Geste (src/lib/swipeBack.ts).
 */

export const DOCK_PATHS = ['/', '/kalender', '/pinnwand'] as const;

export interface SwipeTabs {
  ids: string[];
  value: string;
  onChange: (id: string) => void;
}

export type SwipeAction =
  | { type: 'tab'; id: string }
  | { type: 'route'; path: string }
  | { type: 'sidebar' }
  | null;

/** dir = 1: nach links gewischt (weiter), dir = -1: nach rechts (zurück). */
export function resolveSwipe(dir: 1 | -1, tabs: SwipeTabs | null, pathname: string, dockPaths: readonly string[] = DOCK_PATHS, allowSidebar = true): SwipeAction {
  if (tabs && tabs.ids.length > 1) {
    const i = tabs.ids.indexOf(tabs.value);
    const next = i + dir;
    if (i >= 0 && next >= 0 && next < tabs.ids.length) return { type: 'tab', id: tabs.ids[next] };
  }
  const d = dockPaths.indexOf(pathname);
  if (d >= 0) {
    const next = d + dir;
    if (next >= 0 && next < dockPaths.length) return { type: 'route', path: dockPaths[next] };
  }
  // Nach rechts und nichts davor → Seitenmenü (kommt von links) herausziehen
  if (dir === -1 && allowSidebar) return { type: 'sidebar' };
  return null;
}

/** Genug gewischt? Weit genug oder schnell genug geschnippt. */
export function shouldCommit(dx: number, dtMs: number, width: number): boolean {
  const dist = Math.abs(dx);
  const velocity = dist / Math.max(dtMs, 1);
  return dist > width * 0.28 || (dist > 45 && velocity > 0.45);
}

// ── Registry für die Haupt-Reiter der aktuellen Seite ───────────────────
const tabStack: { current: SwipeTabs }[] = [];

export function getRegisteredTabs(): SwipeTabs | null {
  return tabStack.length ? tabStack[tabStack.length - 1].current : null;
}

/** Wird von `<Tabs swipeable>` genutzt. */
export function useRegisterSwipeTabs(tabs: SwipeTabs | null): void {
  const ref = useRef<{ current: SwipeTabs } | null>(null);
  if (tabs) {
    if (!ref.current) ref.current = { current: tabs };
    else ref.current.current = tabs;
  }
  const active = !!tabs;
  useEffect(() => {
    if (!active || !ref.current) return;
    const entry = ref.current;
    tabStack.push(entry);
    return () => {
      const i = tabStack.indexOf(entry);
      if (i >= 0) tabStack.splice(i, 1);
    };
  }, [active]);
}

// ── Geste ────────────────────────────────────────────────────────────────
const EDGE = 28; // linker Rand gehört der Zurück-Geste
const LOCK = 10; // ab hier wird die Richtung festgelegt
const BLOCKING = 'input, textarea, select, [contenteditable="true"], [data-no-swipe], .leaflet-container, [role="slider"]';

function blockedByTarget(target: EventTarget | null, container: HTMLElement): boolean {
  let el = target instanceof Element ? target : null;
  if (!el) return true;
  if (el.closest(BLOCKING)) return true;
  // Waagerecht scrollbare Bereiche (Reiterleisten, Galerien, Listen) wischen selbst
  while (el && el !== container) {
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 2) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
    el = el.parentElement;
  }
  return false;
}

function overlayOpen(): boolean {
  return !!document.querySelector('[role="dialog"][aria-modal="true"], [data-swipe-block]');
}

export interface SwipeNavOptions {
  pathname: string;
  navigate: (path: string) => void;
  /** Seitenmenü öffnen (Wisch nach rechts ohne Ziel davor) */
  openSidebar?: () => void;
  /** Vor einem Wisch-Seitenwechsel: normale Seiten-Animation aussetzen */
  onRouteSwipe?: () => void;
  onCommit?: () => void;
  disabled?: boolean;
  /** Ändert sich, wenn das Container-Element neu gerendert wird (z. B. nach dem Laden). */
  attachKey?: unknown;
}

export function useSwipeNavigation(containerRef: React.RefObject<HTMLElement | null>, opts: SwipeNavOptions): void {
  const optsRef = useRef(opts);
  optsRef.current = opts;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    let start: { x: number; y: number; t: number } | null = null;
    let lock: 'h' | 'v' | null = null;
    let dx = 0;

    const EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
    const SIDEBAR_PULL = 56; // ab hier geht das Seitenmenü schon während des Wischens auf
    let raf = 0;
    let pendingX = 0;
    const setX = (x: number) => {
      if (reduced) return;
      pendingX = x;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        el.style.transform = pendingX ? `translate3d(${pendingX}px,0,0)` : '';
      });
    };
    const clearX = () => {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      el.style.transform = '';
    };
    const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

    const actionFor = (dir: 1 | -1) =>
      resolveSwipe(dir, getRegisteredTabs(), optsRef.current.pathname, DOCK_PATHS, !!optsRef.current.openSidebar);

    const springBack = async (from: number) => {
      if (reduced || !from) { clearX(); return; }
      const a = el.animate(
        [{ transform: `translate3d(${from}px,0,0)` }, { transform: 'translate3d(0,0,0)' }],
        { duration: 220, easing: EASE_OUT },
      );
      clearX();
      await a.finished.catch(() => undefined);
    };

    const openSidebar = () => {
      start = null;
      lock = null;
      optsRef.current.onCommit?.();
      optsRef.current.openSidebar?.();
    };

    const onStart = (e: TouchEvent) => {
      start = null;
      lock = null;
      dx = 0;
      if (optsRef.current.disabled || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX <= EDGE || overlayOpen() || blockedByTarget(e.target, el)) return;
      start = { x: t.clientX, y: t.clientY, t: Date.now() };
    };

    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const t = e.touches[0];
      const mx = t.clientX - start.x;
      const my = t.clientY - start.y;
      if (!lock) {
        if (Math.abs(mx) < LOCK && Math.abs(my) < LOCK) return;
        lock = Math.abs(mx) > Math.abs(my) * 1.2 ? 'h' : 'v';
        if (lock === 'v') { start = null; return; }
      }
      if (e.cancelable) e.preventDefault();
      dx = mx;
      const action = actionFor(mx < 0 ? 1 : -1);
      if (action?.type === 'sidebar') {
        // Inhalt bleibt stehen, das Menü kommt sofort – kein Gummiband-Stocken
        if (mx > SIDEBAR_PULL) { clearX(); openSidebar(); }
        return;
      }
      // Am Ende: Gummiband-Widerstand statt freiem Mitlaufen
      setX(action ? mx : mx * 0.25);
    };

    const onEnd = async () => {
      if (!start || lock !== 'h') { start = null; return; }
      const dt = Date.now() - start.t;
      start = null;
      const width = el.clientWidth || window.innerWidth;
      const dir: 1 | -1 = dx < 0 ? 1 : -1;
      const action = shouldCommit(dx, dt, width) ? actionFor(dir) : null;
      const from = dx;
      if (!action) { await springBack(from); return; }
      if (action.type === 'sidebar') { clearX(); openSidebar(); return; }

      if (action.type === 'route') optsRef.current.onRouteSwipe?.();
      if (reduced) {
        clearX();
        optsRef.current.onCommit?.();
        if (action.type === 'tab') getRegisteredTabs()?.onChange(action.id);
        else optsRef.current.navigate(action.path);
        return;
      }
      // Raus (bleibt am Ende stehen: fill forwards) → wechseln → rein.
      // Kein Zurückspringen dazwischen, damit die alte Seite nicht aufblitzt.
      const out = el.animate(
        [
          { transform: `translate3d(${from}px,0,0)`, opacity: 1 },
          { transform: `translate3d(${-dir * width * 0.4}px,0,0)`, opacity: 0 },
        ],
        { duration: 140, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
      );
      clearX();
      await out.finished.catch(() => undefined);
      const before = el.textContent ?? '';
      optsRef.current.onCommit?.();
      if (action.type === 'tab') getRegisteredTabs()?.onChange(action.id);
      else {
        optsRef.current.navigate(action.path);
        window.scrollTo({ top: 0 });
      }
      // Erst reinfahren, wenn der neue Inhalt da ist (Seiten werden ggf.
      // nachgeladen) – sonst blitzt kurz die alte Seite wieder auf.
      const t0 = performance.now();
      await nextFrame();
      while (performance.now() - t0 < 900) {
        const now = el.textContent ?? '';
        if (now !== before && now.trim().length > 0) break;
        await nextFrame();
      }
      await nextFrame();
      const inn = el.animate(
        [
          { transform: `translate3d(${dir * width * 0.3}px,0,0)`, opacity: 0 },
          { transform: 'translate3d(0,0,0)', opacity: 1 },
        ],
        { duration: 220, easing: EASE_OUT },
      );
      out.cancel();
      await inn.finished.catch(() => undefined);
    };

    const onCancel = () => {
      const was = start && lock === 'h' ? dx : 0;
      start = null;
      lock = null;
      springBack(was);
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
      clearX();
    };
  }, [containerRef, opts.attachKey]);
}
