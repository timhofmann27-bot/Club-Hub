import type { PushPayload } from '../api/routes/push.ts';

export interface InvitationStepOptions {
  /** DB-Instanz (Default: globale App-DB) — für Tests injizierbar. */
  db?: any;
  /** Push-Versender (Default: sendNotificationToPerson) — für Tests injizierbar. */
  send?: (personId: number, payload: PushPayload) => Promise<void>;
}

/**
 * J2 — Erinnerungs-Ketten automatisieren.
 *
 * Admins konfigurieren pro Event Einladungs-Stufen (`event_invitation_steps`)
 * mit absoluter `scheduled_at`-Zeit (z. B. „Erinnerung", 3 Tage vor dem Event;
 * „Letzte Chance", 1 Tag vorher). Bisher musste jeder Schritt manuell über
 * POST /invitation-steps/:id/trigger ausgelöst werden.
 *
 * Dieser Service sendet stattdessen alle fälligen Stufen automatisch:
 *  - scheduled_at ist gesetzt UND in der Vergangenheit
 *  - noch nicht gesendet (sent_at IS NULL)
 *  - das zugehörige Event ist nicht archiviert
 *
 * Versendet wird identisch zum manuellen Trigger: In-App-Notification + Web-Push
 * an alle eingeladenen Personen mit Profil. Wird vom 15-Minuten-Scheduler in
 * server.ts aufgerufen.
 */
export async function checkAndSendScheduledInvitationSteps(options: InvitationStepOptions = {}) {
  // Defaults lazy laden, damit Tests mit injizierter In-Memory-DB nicht die
  // echte App-DB initialisieren (siehe dailyDigestService).
  const database = options.db ?? (await import('../db/index.ts')).db;
  const send = options.send ?? (await import('../api/routes/push.ts')).sendNotificationToPerson;

  const dueSteps = database.prepare(`
    SELECT s.id, s.event_id, s.name, s.message
    FROM event_invitation_steps s
    JOIN events e ON e.id = s.event_id
    WHERE s.scheduled_at IS NOT NULL
      AND s.sent_at IS NULL
      AND s.scheduled_at <= datetime('now')
      AND e.is_archived = 0
    ORDER BY s.scheduled_at ASC
  `).all() as { id: number; event_id: number; name: string; message: string }[];

  const insertNotif = database.prepare(
    "INSERT INTO notifications (user_type, user_id, title, message, link) VALUES ('person', ?, ?, ?, ?)"
  );
  const markSent = database.prepare('UPDATE event_invitation_steps SET sent_at = CURRENT_TIMESTAMP WHERE id = ?');

  let sent = 0;
  for (const step of dueSteps) {
    const invitees = database.prepare(
      'SELECT p.id, p.password_hash FROM invitees i JOIN persons p ON i.person_id = p.id WHERE i.event_id = ?'
    ).all(step.event_id) as { id: number; password_hash: string | null }[];

    for (const invitee of invitees) {
      if (invitee.password_hash) {
        insertNotif.run(invitee.id, step.name, step.message, `/events/${step.event_id}`);
        send(invitee.id, {
          title: step.name,
          body: step.message,
          url: `/events/${step.event_id}`,
          category: 'invitations',
        }).catch(console.error);
      }
    }
    markSent.run(step.id);
    sent++;
  }
  return sent;
}
