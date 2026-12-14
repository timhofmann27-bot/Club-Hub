import { db } from '../db/index.ts';
import { sendNotificationToPerson } from '../api/routes/push.ts';

export async function checkAndSendDeadlineReminders() {
  const now = new Date();

  // Get configured deadline reminder hours, default to 24
  const setting = db.prepare('SELECT value FROM system_settings WHERE key = ?').get('deadline_reminder_hours') as {value: string} | undefined;
  const reminderHours = Number(setting?.value) || 24;

  // Window: deadline is between (reminderHours - 1) and (reminderHours + 1) hours from now
  const windowStart = new Date(now.getTime() + (reminderHours - 1) * 60 * 60 * 1000).toISOString();
  const windowEnd   = new Date(now.getTime() + (reminderHours + 1) * 60 * 60 * 1000).toISOString();

  const events = db.prepare(`
    SELECT id, title, response_deadline
    FROM events
    WHERE response_deadline IS NOT NULL
      AND response_deadline > ?
      AND response_deadline <= ?
      AND (deadline_reminder_sent IS NULL OR deadline_reminder_sent = 0)
      AND (is_archived IS NULL OR is_archived = 0)
  `).all(windowStart, windowEnd) as { id: number; title: string; response_deadline: string }[];

  for (const event of events) {
    const inviteesToRemind = db.prepare(`
      SELECT i.person_id, i.status, i.token
      FROM invitees i
      WHERE i.event_id = ? AND (i.status = 'pending' OR i.status IS NULL OR i.status = 'maybe')
    `).all(event.id) as { person_id: number; status: string | null; token: string }[];

    let sent = 0;
    for (const invitee of inviteesToRemind) {
      if (!invitee.person_id) continue;
      const isMaybe = invitee.status === 'maybe';
      const notifTitle = `Frist läuft ab: ${event.title}`;
      const notifBody = isMaybe
        ? 'Du hast noch mit „Vielleicht" geantwortet — kannst du dich jetzt festlegen?'
        : `Noch ${reminderHours} Stunden! Bitte gib jetzt deine Rückmeldung ab.`;

      // Also write to database notifications table for in-App menu
      db.prepare(`
        INSERT INTO notifications (user_type, user_id, title, message, link)
        VALUES ('person', ?, ?, ?, ?)
      `).run(
        invitee.person_id,
        notifTitle,
        notifBody,
        `/events/${event.id}`
      );

      // Zusätzlich als echtes Web-Push aufs Handy — die In-App-Notiz allein
      // erreicht niemanden, der die App gerade nicht offen hat.
      // Mit `actions` + `token` kann die Zusage direkt aus der Notification
      // heraus gespeichert werden. „Absagen …" öffnet die Aktion, weil eine
      // Absage nur mit Grund möglich ist.
      sendNotificationToPerson(invitee.person_id, {
        title: notifTitle,
        body: notifBody,
        url: `/events/${event.id}`,
        token: invitee.token,
        actions: [
          { action: 'rsvp-yes', title: 'Zusage ✓' },
          { action: 'rsvp-no', title: 'Absagen …' },
        ],
        category: 'reminders',
      }).catch(console.error);

      sent++;
    }

    db.prepare('UPDATE events SET deadline_reminder_sent = 1 WHERE id = ?').run(event.id);
    console.log(`[Reminder] Event "${event.title}" — ${sent} Erinnerungen gesendet (Intervall: ${reminderHours}h).`);
  }
}
