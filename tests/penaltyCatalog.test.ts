import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { penaltyCatalogSchema } from '../src/api/schemas.ts';
import {
  createPenaltyCatalogEntry,
  deletePenaltyCatalogEntry,
  listPenaltyCatalog,
  PenaltyCatalogError,
  updatePenaltyCatalogEntry,
  type PenaltyCatalogInput,
} from '../src/services/penaltyCatalogService.ts';
import { describePenalty, parseEuroPenaltyText, penaltyKind, penaltyStatusLabel, PENALTY_STATUS_LABEL, sumOpenMoney } from '../src/lib/penaltyCatalog.ts';

/** Schema wie in src/db/index.ts (penalty_catalog inkl. alter, ungenutzter points-Spalte + penalties). */
function createDatabase() {
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  database.exec(`
    CREATE TABLE persons (id INTEGER PRIMARY KEY, name TEXT NOT NULL, deleted_at DATETIME);
    CREATE TABLE penalty_catalog (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL UNIQUE COLLATE NOCASE,
      description TEXT,
      points INTEGER NOT NULL DEFAULT 1 CHECK (points BETWEEN 1 AND 5),
      in_kind_penalty TEXT,
      amount_cents INTEGER,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE penalties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
      catalog_id INTEGER REFERENCES penalty_catalog(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      in_kind_penalty TEXT,
      amount_cents INTEGER,
      status TEXT NOT NULL DEFAULT 'open'
    );
    INSERT INTO persons (id, name) VALUES (1, 'Anna');
  `);
  return database;
}

const entry = (overrides: Partial<PenaltyCatalogInput> = {}): PenaltyCatalogInput => ({
  title: 'Unentschuldigt gefehlt',
  description: null,
  in_kind_penalty: 'Kuchen zum nächsten Treffen',
  amount_cents: null,
  is_active: true,
  sort_order: 0,
  ...overrides,
});

test('Katalog-Schema: Grenzen, Sanitizing, leere Optionalfelder werden null, keine Punkte', () => {
  const parsed = penaltyCatalogSchema.parse({
    title: '  <b>Zu spät</b> gekommen ',
    description: '   ',
    in_kind_penalty: '<script>x</script>Runde Getränke',
    points: 3,
  });
  assert.equal(parsed.title, 'Zu spät gekommen');
  assert.equal(parsed.description, null);
  assert.equal(parsed.in_kind_penalty, 'Runde Getränke');
  assert.equal(parsed.is_active, true);
  assert.equal(parsed.sort_order, 0);
  assert.equal('points' in parsed, false);

  assert.equal(penaltyCatalogSchema.safeParse({ title: 'ab' }).success, false);
  assert.equal(penaltyCatalogSchema.safeParse({ title: 'x'.repeat(81) }).success, false);
  assert.equal(penaltyCatalogSchema.safeParse({ title: 'Gültig', in_kind_penalty: 'x'.repeat(201) }).success, false);
});

test('Anlegen, Auflisten (aktiv/alle), Ändern und doppelte Titel', () => {
  const db = createDatabase();
  const a = createPenaltyCatalogEntry(db, entry({ title: 'Zu spät' }));
  createPenaltyCatalogEntry(db, entry({ title: 'Unentschuldigt gefehlt' }));
  createPenaltyCatalogEntry(db, entry({ title: 'Alte Regel', is_active: false }));

  assert.deepEqual(listPenaltyCatalog(db, { includeInactive: false }).map((r) => r.title), ['Unentschuldigt gefehlt', 'Zu spät']);
  const all = listPenaltyCatalog(db, { includeInactive: true });
  assert.equal(all.length, 3);
  assert.equal(all[2].title, 'Alte Regel', 'inaktive stehen hinten');
  assert.equal('points' in all[0], false);

  assert.throws(
    () => createPenaltyCatalogEntry(db, entry({ title: 'ZU Spät' })),
    (e: unknown) => e instanceof PenaltyCatalogError && e.status === 400,
  );

  updatePenaltyCatalogEntry(db, a, entry({ title: 'Zu spät', in_kind_penalty: null, is_active: false }));
  const row = listPenaltyCatalog(db, { includeInactive: true }).find((r) => r.id === a)!;
  assert.equal(row.in_kind_penalty, null);
  assert.equal(row.is_active, 0);

  assert.throws(
    () => updatePenaltyCatalogEntry(db, a, entry({ title: 'Unentschuldigt gefehlt' })),
    (e: unknown) => e instanceof PenaltyCatalogError && e.status === 400,
  );
  assert.throws(
    () => updatePenaltyCatalogEntry(db, 999, entry()),
    (e: unknown) => e instanceof PenaltyCatalogError && e.status === 404,
  );
});

test('Löschen der Vorlage lässt vergebene Strafen mit Snapshot stehen', () => {
  const db = createDatabase();
  const catalogId = createPenaltyCatalogEntry(db, entry());
  db.prepare("INSERT INTO penalties (person_id, catalog_id, title, in_kind_penalty) VALUES (1, ?, 'Unentschuldigt gefehlt', 'Kuchen')").run(catalogId);

  deletePenaltyCatalogEntry(db, catalogId);
  const after = db.prepare('SELECT catalog_id, title, in_kind_penalty FROM penalties').all() as any[];
  assert.deepEqual(after, [{ catalog_id: null, title: 'Unentschuldigt gefehlt', in_kind_penalty: 'Kuchen' }]);

  assert.throws(() => deletePenaltyCatalogEntry(db, catalogId), (e: unknown) => e instanceof PenaltyCatalogError && e.status === 404);
});

test('Strafen-Text und Status-Beschriftung', () => {
  assert.equal(describePenalty({ title: 'Zu spät', in_kind_penalty: null }), 'Zu spät');
  assert.equal(describePenalty({ title: 'Zu spät', in_kind_penalty: '  ' }), 'Zu spät');
  assert.equal(describePenalty({ title: 'Zu spät', in_kind_penalty: 'Kuchen' }), 'Zu spät – Sachstrafe: Kuchen');
  assert.deepEqual(PENALTY_STATUS_LABEL, { open: 'Offen', done: 'Erledigt', revoked: 'Aufgehoben' });
});

test('Katalog-Schema: Geldbetrag ODER Sachstrafe', () => {
  const money = penaltyCatalogSchema.parse({ title: 'Nicht abgestimmt', amount_cents: 1000 });
  assert.equal(money.amount_cents, 1000);
  assert.equal(money.in_kind_penalty, null);
  assert.equal(penaltyCatalogSchema.parse({ title: 'Ohne Strafe' }).amount_cents, null);
  // beides gleichzeitig ist nicht erlaubt
  assert.equal(penaltyCatalogSchema.safeParse({ title: 'Beides', amount_cents: 500, in_kind_penalty: 'Kuchen' }).success, false);
  // leerer Text + Betrag ist ok (Text wird null)
  assert.equal(penaltyCatalogSchema.safeParse({ title: 'Betrag', amount_cents: 500, in_kind_penalty: '  ' }).success, true);
  for (const bad of [0, -100, 100_001, 12.5]) {
    assert.equal(penaltyCatalogSchema.safeParse({ title: 'Falsch', amount_cents: bad }).success, false, `amount_cents ${bad}`);
  }
});

test('Katalog speichert und liest den Geldbetrag', () => {
  const db = createDatabase();
  const id = createPenaltyCatalogEntry(db, entry({ title: 'Nicht abgestimmt', in_kind_penalty: null, amount_cents: 1000 }));
  assert.equal(listPenaltyCatalog(db, { includeInactive: true })[0].amount_cents, 1000);
  updatePenaltyCatalogEntry(db, id, entry({ title: 'Nicht abgestimmt', in_kind_penalty: 'Kuchen', amount_cents: null }));
  const row = listPenaltyCatalog(db, { includeInactive: true })[0];
  assert.equal(row.amount_cents, null);
  assert.equal(row.in_kind_penalty, 'Kuchen');
});

test('Alte Freitexte: nur Beträge mit € werden zu Geldstrafen', () => {
  assert.equal(parseEuroPenaltyText('10€'), 1000);
  assert.equal(parseEuroPenaltyText(' 10 € '), 1000);
  assert.equal(parseEuroPenaltyText('5,50 €'), 550);
  assert.equal(parseEuroPenaltyText('€ 5'), 500);
  assert.equal(parseEuroPenaltyText('10'), null);
  assert.equal(parseEuroPenaltyText('Kuchen'), null);
  assert.equal(parseEuroPenaltyText('10€ und Kuchen'), null);
  assert.equal(parseEuroPenaltyText('0 €'), null);
  assert.equal(parseEuroPenaltyText(null), null);
});

test('Beschreibung, Art, Status-Text und offene Summe', () => {
  assert.equal(describePenalty({ title: 'Nicht abgestimmt', in_kind_penalty: null, amount_cents: 1000 }), 'Nicht abgestimmt – Geldstrafe: 10,00\u00a0€');
  assert.equal(penaltyKind({ in_kind_penalty: null, amount_cents: 500 }), 'money');
  assert.equal(penaltyKind({ in_kind_penalty: 'Kuchen', amount_cents: null }), 'in_kind');
  assert.equal(penaltyKind({ in_kind_penalty: null }), 'none');
  assert.equal(penaltyStatusLabel('done', { in_kind_penalty: null, amount_cents: 500 }), 'Bezahlt');
  assert.equal(penaltyStatusLabel('done', { in_kind_penalty: 'Kuchen' }), 'Erledigt');
  assert.equal(penaltyStatusLabel('open', { in_kind_penalty: null, amount_cents: 500 }), 'Offen');
  assert.deepEqual(
    sumOpenMoney([
      { status: 'open', amount_cents: 1000 },
      { status: 'open', amount_cents: 550 },
      { status: 'done', amount_cents: 1000 },
      { status: 'open', amount_cents: null },
    ]),
    { cents: 1550, count: 2 },
  );
});
