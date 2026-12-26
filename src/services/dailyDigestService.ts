import type { PushPayload } from '../api/routes/push.ts';

const DIGEST_SENT_KEY = 'last_daily_digest_date';

export interface DigestOptions {
  /** DB-Instanz (Default: globale App-DB) — für Tests injizierbar. */
  db?: any;
  /** Push-Versender (Default: sendNotificationToPerson) — für Tests injizierbar. */
  send?: (personId: number, payload: PushPayload) => Promise<void>;
  /** Aktuelle Zeit (Default: new Date()) — für Tests injizierbar. */
  now?: Date;
}

/**
 * Sendet einmal pro Tag (Standard: 07:00–07:59 Uhr) einen personalisierten
 * „Tages-Überblick" per Web-Push an alle Mitglieder mit Push-Abonnement —
 * aber nur, wenn für die Person tatsächlich etwas ansteht:
 *  - Aktionen heute (Uhrzeit + Titel)
 *  - offene Rückmeldungen
 *  - offene Terminabstimmungen, in denen die Person noch nicht abgestimmt hat
 *
 * Konfigurierbar über system_settings:
 *  - daily_digest_enabled ('0' deaktiviert, alles andere aktiviert)
 *  - daily_digest_hour   (Stunde, Standard 7)
 *
 * Wird vom 15-Minuten-Scheduler in server.ts aufgerufen und läuft nur im
 * konfigurierten Stundenfenster — einmal pro Tag (Guard via system_settings).
 */
export async function checkAndSendDailyDigest(options: DigestOptions = {}) {
  // Die Defaults werden erst bei Bedarf geladen: Tests injizieren eine
  // In-Memory-DB, und sollen dabei nicht die echte App-DB (inkl. Migrationen
  // und ADMIN_PASSWORD-Pflicht) initialisieren.
  const database = options.db ?? (await import('../db/index.ts')).db;
  const send = options.send ?? (await import('../api/routes/push.ts')).sendNotificationToPerson;
  const now = options.now ?? new Date();

  const enabledSetting = database
    .prepare("SELECT value FROM system_settings WHERE key = 'daily_digest_enabled'")
    .get() as { value: string } | undefined;
  if (enabledSetting?.value === '0') return;

  const hourSetting = database
    .prepare("SELECT value FROM system_settings WHERE key = 'daily_digest_hour'")
    .get() as { value: string } | undefined;
  const digestHour = Number(hourSetting?.value) || 7;
  if (now.getHours() !== digestHour) return;

  const todayStr = now.toISOString().slice(0, 10);
  const sentRow = database
    .prepare('SELECT value FROM system_settings WHERE key = ?')
    .get(DIGEST_SENT_KEY) as { value: string } | undefined;
  if (sentRow?.value === todayStr) return;

  // Nur Personen mit aktivem Push-Abonnement — wer Push nicht aktiviert hat,
  // möchte auch keinen Digest auf dem Handy.
  const persons = database.prepare(`
    SELECT DISTINCT ps.person_id
    FROM push_subscriptions ps
    JOIN persons p ON p.id = ps.person_id
    WHERE (p.password_hash IS NOT NULL OR p.google_id IS NOT NULL)
  `).all() as { person_id: number }[];

  const insertNotif = database.prepare(`
    INSERT INTO notifications (user_type, user_id, title, message, link)
    VALUES ('person', ?, 'Dein Tages-Überblick', ?, '/dashboard')
  `);

  let sent = 0;
  for (const person of persons) {
    const lines: string[] = [];

    // Aktionen heute
    const eventsToday = database.prepare(`
      SELECT e.title, e.date
      FROM invitees i
      JOIN events e ON e.id = i.event_id
      WHERE i.person_id = ?
        AND date(e.date) = date('now', 'localtime')
        AND (e.is_archived IS NULL OR e.is_archived = 0)
      ORDER BY e.date ASC
    `).all(person.person_id) as { title: string; date: string }[];

    if (eventsToday.length > 0) {
      lines.push('Heute:');
      for (const ev of eventsToday) {
        const time = new Date(ev.date).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        lines.push(`• ${time} ${ev.title}`);
      }
    }

    // Offene Rückmeldungen (künftige Aktionen)
    const openRsvps = database.prepare(`
      SELECT COUNT(*) AS count
      FROM invitees i
      JOIN events e ON e.id = i.event_id
      WHERE i.person_id = ?
        AND (i.status IS NULL OR i.status = 'pending')
        AND date(e.date) >= date('now', 'localtime')
        AND (e.is_archived IS NULL OR e.is_archived = 0)
    `).get(person.person_id) as { count: number };
    if (openRsvps.count > 0) {
      lines.push(`Offene Rückmeldungen: ${openRsvps.count}`);
    }

    // Offene Terminabstimmungen, in denen noch nicht abgestimmt wurde.
    // WICHTIG: pro UMFRAGE prüfen, nicht pro Option — wer bei einer von
    // mehreren Optionen abgestimmt hat, hat die Umfrage erledigt.
    const openPolls = database.prepare(`
      SELECT COUNT(*) AS count
      FROM date_polls p
      WHERE p.is_closed = 0
        AND NOT EXISTS (
          SELECT 1 FROM date_poll_votes v
          JOIN date_poll_options o ON o.id = v.option_id
          WHERE o.poll_id = p.id AND v.person_id = ?
        )
    `).get(person.person_id) as { count: number };
    if (openPolls.count > 0) {
      lines.push(`Offene Terminabstimmungen: ${openPolls.count}`);
    }

    if (lines.length === 0) continue;

    const body = lines.join('\n');
    insertNotif.run(person.person_id, body);
    send(person.person_id, {
      title: 'Dein Tages-Überblick',
      body,
      url: '/dashboard',
      category: 'digest',
    }).catch(console.error);
    sent++;
  }

  // Auch bei „nichts ansteht" als gesendet markieren — es soll nur einmal
  // pro Tag geprüft werden.
  database.prepare(
    'INSERT INTO system_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(DIGEST_SENT_KEY, todayStr);

  console.log(`[Digest] Tages-Überblick versendet an ${sent} Mitglied(er).`);
}
