import {
  Home, CalendarDays, Pin, Users, UserCircle, Settings, Scale,
  LayoutDashboard, type LucideIcon,
} from 'lucide-react';

/**
 * Eine Navigationsquelle für die ganze App: Seitenmenü („Mehr“), Desktop-
 * Leiste, Tastenkürzel, Breadcrumb und die für Mitglieder gesperrten Pfade
 * lesen alle aus NAV_ITEMS. Neue Seiten nur hier eintragen.
 * Tests: tests/navigation.test.ts
 */
export type NavGroup = 'app' | 'me' | 'admin';

export interface NavItem {
  path: string;
  label: string;
  icon: LucideIcon;
  group: NavGroup;
  /** Nur für Admins sichtbar; Mitglieder werden von dem Pfad weggeleitet. */
  adminOnly?: boolean;
  /** In der Desktop-Kopfleiste direkt anzeigen. */
  desktop?: boolean;
  /** Tastenkürzel (Desktop). */
  shortcut?: string;
  /** Text in der Kürzel-Hilfe. */
  shortcutLabel?: string;
}

export const NAV_GROUP_LABEL: Record<NavGroup, string> = {
  app: 'App',
  me: 'Ich',
  admin: 'Verwaltung',
};

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Termine', icon: Home, group: 'app', desktop: true, shortcut: 'g', shortcutLabel: 'Zu den Terminen' },
  { path: '/kalender', label: 'Kalender', icon: CalendarDays, group: 'app', desktop: true, shortcut: 'k', shortcutLabel: 'Zum Kalender' },
  { path: '/pinnwand', label: 'Pinnwand', icon: Pin, group: 'app', desktop: true, shortcut: 'w', shortcutLabel: 'Zur Pinnwand' },
  { path: '/persons', label: 'Mitglieder', icon: Users, group: 'app', shortcut: 'm', shortcutLabel: 'Zu den Mitgliedern' },
  { path: '/satzung', label: 'Satzung', icon: Scale, group: 'app' },
  { path: '/profil', label: 'Mein Profil', icon: UserCircle, group: 'me', shortcut: 'p', shortcutLabel: 'Zum Profil' },
  { path: '/einstellungen', label: 'Einstellungen', icon: Settings, group: 'me' },
  { path: '/orga', label: 'Orga-Übersicht', icon: LayoutDashboard, group: 'admin', adminOnly: true, shortcut: 'o', shortcutLabel: 'Zur Orga-Übersicht' },
];

/** Verwaltungs-Unterseiten ohne eigenen Menüeintrag. */
const EXTRA_ADMIN_ONLY_PATHS = ['/stats', '/persons/requests', '/registration-requests', '/admin'];

/** Pfade, von denen Mitglieder weggeleitet werden (inkl. Unterpfade). */
export const ADMIN_ONLY_PATHS: string[] = [
  ...NAV_ITEMS.filter((item) => item.adminOnly).map((item) => item.path),
  ...EXTRA_ADMIN_ONLY_PATHS,
];

export function isAdminOnlyPath(pathname: string): boolean {
  return ADMIN_ONLY_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

export function navItemsFor(isAdmin: boolean): NavItem[] {
  return NAV_ITEMS.filter((item) => isAdmin || !item.adminOnly);
}

export function navSections(isAdmin: boolean): Array<{ group: NavGroup; title: string; items: NavItem[] }> {
  const items = navItemsFor(isAdmin);
  return (Object.keys(NAV_GROUP_LABEL) as NavGroup[])
    .map((group) => ({ group, title: NAV_GROUP_LABEL[group], items: items.filter((i) => i.group === group) }))
    .filter((section) => section.items.length > 0);
}

export function desktopNavItems(isAdmin: boolean): NavItem[] {
  return navItemsFor(isAdmin).filter((item) => item.desktop);
}

/** Pfade der Bottom-Dock-Einträge (Handy) – dieselben wie beim Wischen. */
export { DOCK_PATHS as DOCK_NAV_PATHS } from './swipeNav.ts';

/** Ist der Menüeintrag für die aktuelle Seite aktiv? Aktionsseiten zählen zu „Aktionen“. */
export function isNavActive(itemPath: string, pathname: string): boolean {
  if (itemPath === '/') return pathname === '/' || pathname.startsWith('/events');
  return pathname === itemPath || pathname.startsWith(itemPath + '/');
}

/** Tastenkürzel für die Rolle: Taste → Ziel. */
export function navShortcuts(isAdmin: boolean): Array<{ key: string; path: string; label: string }> {
  return navItemsFor(isAdmin)
    .filter((item) => item.shortcut)
    .map((item) => ({ key: item.shortcut!, path: item.path, label: item.shortcutLabel ?? item.label }));
}

export interface BreadcrumbItem {
  label: string;
  path: string;
}

/** Breadcrumb: Startseite → Bereich → Unterseite. */
export function breadcrumbFor(pathname: string): BreadcrumbItem[] {
  const home = { label: 'Termine', path: '/' };
  if (pathname === '/') return [home];
  if (pathname.startsWith('/events/')) return [home, { label: 'Termin', path: pathname }];
  if (pathname.startsWith('/profil/')) return [home, { label: 'Mitglieder', path: '/persons' }, { label: 'Profil', path: pathname }];
  const item = NAV_ITEMS.find((i) => i.path === pathname);
  return item ? [home, { label: item.label, path: item.path }] : [home];
}
