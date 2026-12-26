import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_ONLY_PATHS,
  NAV_ITEMS,
  breadcrumbFor,
  desktopNavItems,
  isAdminOnlyPath,
  isNavActive,
  navItemsFor,
  navSections,
  navShortcuts,
} from '../src/lib/navigation.ts';

test('Menüeinträge: Pfade eindeutig, Mitglieder sehen keine Verwaltung', () => {
  const paths = NAV_ITEMS.map((i) => i.path);
  assert.equal(new Set(paths).size, paths.length);

  const member = navItemsFor(false);
  assert.ok(member.every((i) => !i.adminOnly));
  assert.ok(navItemsFor(true).length > member.length);

  assert.deepEqual(navSections(false).map((s) => s.title), ['App', 'Ich']);
  assert.deepEqual(navSections(true).map((s) => s.title), ['App', 'Ich', 'Verwaltung']);
  // Einstellungen + Profil für alle an derselben Stelle
  for (const isAdmin of [false, true]) {
    const me = navSections(isAdmin).find((s) => s.group === 'me')!;
    assert.deepEqual(me.items.map((i) => i.path), ['/profil', '/einstellungen']);
  }
});

test('Desktop-Leiste ist für beide Rollen gleich und ohne Verwaltung', () => {
  const member = desktopNavItems(false).map((i) => i.path);
  assert.deepEqual(member, desktopNavItems(true).map((i) => i.path));
  assert.ok(member.includes('/'));
});

test('Gesperrte Pfade für Mitglieder inkl. Unterpfade', () => {
  for (const item of NAV_ITEMS.filter((i) => i.adminOnly)) {
    assert.ok(ADMIN_ONLY_PATHS.includes(item.path));
  }
  assert.equal(isAdminOnlyPath('/persons/requests'), true);
  assert.equal(isAdminOnlyPath('/admin/shop'), true);
  assert.equal(isAdminOnlyPath('/persons'), false);
  assert.equal(isAdminOnlyPath('/profil'), false);
  assert.equal(isAdminOnlyPath('/satzung'), false, 'Satzung ist für alle lesbar');
  assert.equal(isAdminOnlyPath('/administrator'), false, 'nur echte Unterpfade');
  assert.ok(navItemsFor(false).some((i) => i.path === '/satzung'));
});

test('Tastenkürzel: eindeutig, Admin-Ziele nur für Admins', () => {
  const keys = NAV_ITEMS.filter((i) => i.shortcut).map((i) => i.shortcut);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(!keys.includes('n'), '„n“ ist für Benachrichtigungen reserviert');
  const member = navShortcuts(false);
  assert.ok(member.every((s) => !isAdminOnlyPath(s.path)));
  assert.ok(navShortcuts(true).length >= member.length);
});

test('Aktiv-Markierung und Breadcrumb', () => {
  assert.equal(isNavActive('/', '/events/4'), true);
  assert.equal(isNavActive('/', '/kalender'), false);
  assert.equal(isNavActive('/persons', '/persons/requests'), true);
  assert.equal(isNavActive('/shop', '/shopping'), false);

  assert.deepEqual(breadcrumbFor('/'), [{ label: 'Termine', path: '/' }]);
  assert.deepEqual(breadcrumbFor('/satzung').map((b) => b.label), ['Termine', 'Satzung']);
  assert.deepEqual(breadcrumbFor('/strafenkatalog').map((b) => b.label), ['Termine']);
  assert.deepEqual(breadcrumbFor('/profil/7').map((b) => b.label), ['Termine', 'Mitglieder', 'Profil']);
  assert.deepEqual(breadcrumbFor('/events/3').map((b) => b.label), ['Termine', 'Termin']);
  assert.deepEqual(breadcrumbFor('/unbekannt'), [{ label: 'Termine', path: '/' }]);
});
