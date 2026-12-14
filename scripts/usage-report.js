#!/usr/bin/env node
// Nutzungsbericht Gamification (Shop, Coins, Tausch, Erfolge …) – NUR LESEND.
//
//   node scripts/usage-report.js                 # data/data.db
//   node scripts/usage-report.js /pfad/zur.db    # andere Datei (z. B. Backup)
//   node scripts/usage-report.js --days 30       # Zeitraum (Standard 90 Tage)
//
// Öffnet die Datenbank mit readonly: true – es wird nichts geschrieben.
// Jede Kennzahl ist einzeln abgesichert: fehlt eine Tabelle/Spalte (ältere
// Version), steht dort „–“ statt eines Abbruchs.
import path from 'path';
import fs from 'fs';
import Database from 'better-sqlite3';

const args = process.argv.slice(2);
const daysIdx = args.indexOf('--days');
const DAYS = daysIdx >= 0 ? Math.max(1, Number(args[daysIdx + 1]) || 90) : 90;
const fileArg = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--days');
const DB_FILE = fileArg ? path.resolve(fileArg) : path.join(process.cwd(), 'data', 'data.db');

if (!fs.existsSync(DB_FILE)) {
  console.error('Datenbank nicht gefunden:', DB_FILE);
  process.exit(1);
}

const db = new Database(DB_FILE, { readonly: true, fileMustExist: true });
const SINCE = `datetime('now', '-${DAYS} days')`;

/** Führt eine Zählabfrage aus; bei fehlender Tabelle/Spalte → null. */
function q(sql) {
  try {
    const row = db.prepare(sql).get();
    const v = row ? Object.values(row)[0] : null;
    return v == null ? 0 : v;
  } catch {
    return null;
  }
}
const fmt = (v) => (v == null ? '–' : typeof v === 'number' ? v.toLocaleString('de-DE') : String(v));

const members = q(`SELECT COUNT(*) FROM persons WHERE password_hash IS NOT NULL`);
const activeMembers = q(`SELECT COUNT(DISTINCT person_id) FROM invitees WHERE responded_at >= ${SINCE}`);

// [Bereich, Kennzahl, gesamt, im Zeitraum, Personen gesamt, Personen im Zeitraum]
const rows = [
  ['Shop', 'Käufe mit Coins',
    q(`SELECT COUNT(*) FROM person_purchases WHERE COALESCE(acquired_source,'purchase') = 'purchase'`),
    q(`SELECT COUNT(*) FROM person_purchases WHERE COALESCE(acquired_source,'purchase') = 'purchase' AND created_at >= ${SINCE}`),
    q(`SELECT COUNT(DISTINCT person_id) FROM person_purchases WHERE COALESCE(acquired_source,'purchase') = 'purchase'`),
    q(`SELECT COUNT(DISTINCT person_id) FROM person_purchases WHERE COALESCE(acquired_source,'purchase') = 'purchase' AND created_at >= ${SINCE}`)],
  ['Shop', 'Mystery-Box geöffnet',
    q(`SELECT COUNT(*) FROM coin_transactions WHERE kind = 'spend_box'`),
    q(`SELECT COUNT(*) FROM coin_transactions WHERE kind = 'spend_box' AND created_at >= ${SINCE}`),
    q(`SELECT COUNT(DISTINCT person_id) FROM coin_transactions WHERE kind = 'spend_box'`),
    q(`SELECT COUNT(DISTINCT person_id) FROM coin_transactions WHERE kind = 'spend_box' AND created_at >= ${SINCE}`)],
  ['Shop', 'Gegenstände verkauft',
    q(`SELECT COUNT(*) FROM coin_transactions WHERE kind = 'earn_sell'`),
    q(`SELECT COUNT(*) FROM coin_transactions WHERE kind = 'earn_sell' AND created_at >= ${SINCE}`),
    q(`SELECT COUNT(DISTINCT person_id) FROM coin_transactions WHERE kind = 'earn_sell'`),
    q(`SELECT COUNT(DISTINCT person_id) FROM coin_transactions WHERE kind = 'earn_sell' AND created_at >= ${SINCE}`)],
  ['Sozial', 'Geschenke',
    q(`SELECT COUNT(*) FROM person_purchases WHERE gift_from_person_id IS NOT NULL`),
    q(`SELECT COUNT(*) FROM person_purchases WHERE gift_from_person_id IS NOT NULL AND created_at >= ${SINCE}`),
    q(`SELECT COUNT(DISTINCT gift_from_person_id) FROM person_purchases WHERE gift_from_person_id IS NOT NULL`),
    q(`SELECT COUNT(DISTINCT gift_from_person_id) FROM person_purchases WHERE gift_from_person_id IS NOT NULL AND created_at >= ${SINCE}`)],
  ['Sozial', 'Tauschangebote',
    q(`SELECT COUNT(*) FROM shop_trades`),
    q(`SELECT COUNT(*) FROM shop_trades WHERE created_at >= ${SINCE}`),
    q(`SELECT COUNT(DISTINCT from_person_id) FROM shop_trades`),
    q(`SELECT COUNT(DISTINCT from_person_id) FROM shop_trades WHERE created_at >= ${SINCE}`)],
  ['Sozial', 'davon angenommen',
    q(`SELECT COUNT(*) FROM shop_trades WHERE status = 'accepted'`),
    q(`SELECT COUNT(*) FROM shop_trades WHERE status = 'accepted' AND created_at >= ${SINCE}`),
    null, null],
  ['Coins', 'Buchungen gesamt',
    q(`SELECT COUNT(*) FROM coin_transactions`),
    q(`SELECT COUNT(*) FROM coin_transactions WHERE created_at >= ${SINCE}`),
    q(`SELECT COUNT(DISTINCT person_id) FROM coin_transactions`),
    q(`SELECT COUNT(DISTINCT person_id) FROM coin_transactions WHERE created_at >= ${SINCE}`)],
  ['Erfolge', 'Erfolge freigeschaltet',
    q(`SELECT COUNT(*) FROM person_achievements_seen`),
    q(`SELECT COUNT(*) FROM person_achievements_seen WHERE seen_at >= ${SINCE}`),
    q(`SELECT COUNT(DISTINCT person_id) FROM person_achievements_seen`),
    q(`SELECT COUNT(DISTINCT person_id) FROM person_achievements_seen WHERE seen_at >= ${SINCE}`)],
];

// Zustände (ohne Zeitbezug)
const state = [
  ['Shop-Ziel gesetzt', q(`SELECT COUNT(*) FROM persons WHERE shop_goal_item_id IS NOT NULL`)],
  ['Theme ausgerüstet', q(`SELECT COUNT(*) FROM persons WHERE equipped_theme IS NOT NULL AND equipped_theme != ''`)],
  ['Titel ausgerüstet', q(`SELECT COUNT(*) FROM persons WHERE equipped_title IS NOT NULL AND equipped_title != ''`)],
  ['Banner ausgerüstet', q(`SELECT COUNT(*) FROM persons WHERE equipped_calling_card IS NOT NULL AND equipped_calling_card != ''`)],
  ['Mitglieder mit XP > 0', q(`SELECT COUNT(*) FROM persons WHERE COALESCE(xp, 0) > 0`)],
  ['Coins im Umlauf (Summe)', q(`SELECT COALESCE(SUM(jaeger_coins), 0) FROM persons`)],
  ['Aktive Shop-Artikel', q(`SELECT COUNT(*) FROM shop_items WHERE is_active = 1`)],
];

const pct = (n) => (n == null || !members ? '' : ` (${Math.round((n / members) * 100)} %)`);

console.log(`\nJT Orga – Nutzungsbericht Gamification`);
console.log(`Datenbank: ${DB_FILE}`);
console.log(`Stand: ${new Date().toLocaleString('de-DE')} · Zeitraum: letzte ${DAYS} Tage\n`);
console.log(`Mitglieder mit App-Profil: ${fmt(members)} · davon in ${DAYS} Tagen auf Einladungen reagiert: ${fmt(activeMembers)}\n`);

console.table(rows.map(([bereich, kennzahl, total, recent, people, peopleRecent]) => ({
  Bereich: bereich,
  Kennzahl: kennzahl,
  Gesamt: fmt(total),
  [`${DAYS} Tage`]: fmt(recent),
  'Personen gesamt': people === null && total !== null ? '' : fmt(people) + pct(people),
  [`Personen ${DAYS} T.`]: peopleRecent === null && recent !== null ? '' : fmt(peopleRecent) + pct(peopleRecent),
})));

console.log('\nZustand heute');
console.table(state.map(([k, v]) => ({ Kennzahl: k, Wert: fmt(v) + (/(gesetzt|ausgerüstet|XP)/.test(k) ? pct(v) : '') })));

console.log('\nLesehilfe: „Personen“ = verschiedene Mitglieder, Prozent bezogen auf alle mit App-Profil.');
console.log('Faustregel: Nutzen weniger als ~10 % der Mitglieder eine Funktion in 90 Tagen, ist sie ein Kandidat zum Entfernen.\n');

db.close();
