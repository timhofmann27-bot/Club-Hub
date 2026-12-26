import { Router } from 'express';
import { z } from 'zod';
import webpush from 'web-push';
import { db, getTeamDb, teamName } from '../../db/index.ts';
import { currentTeamId, listTeamIds } from '../../db/teams.ts';
import { accountOfPerson, membershipsOf } from '../../services/accountService.ts';
import { requirePersonAuth } from '../helpers.ts';
import { isGonePushSubscription, pushErrorReason } from '../pushDelivery.ts';

const configuredPublicKey = process.env.VAPID_PUBLIC_KEY;
const configuredPrivateKey = process.env.VAPID_PRIVATE_KEY;
const isProduction = process.env.NODE_ENV === 'production';

if ((!configuredPublicKey || !configuredPrivateKey)
    && (isProduction || configuredPublicKey || configuredPrivateKey)) {
  console.error(
    'Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY together. ' +
    'Generate a fresh pair with: npx web-push generate-vapid-keys'
  );
  process.exit(1);
}

const vapidKeys = configuredPublicKey && configuredPrivateKey
  ? { publicKey: configuredPublicKey, privateKey: configuredPrivateKey }
  : webpush.generateVAPIDKeys();
if (!configuredPublicKey) {
  console.warn('[push] Using an ephemeral VAPID key pair for local development.');
}

// Apple Push lehnt .local/localhost im VAPID-Subject mit 403 BadJwtToken ab.
// FCM akzeptiert dasselbe JWT. Subject muss eine öffentliche mailto:/https:-URL sein.
webpush.setVapidDetails(
  process.env.VAPID_SUBJECT || 'mailto:local@example.invalid',
  vapidKeys.publicKey,
  vapidKeys.privateKey
);

export const pushRouter = Router();

// Endpoint to save subscription
pushRouter.post('/subscribe', requirePersonAuth, (req: any, res) => {
  try {
    const subscriptionSchema = z.object({
      endpoint: z.string().url(),
      keys: z.object({
        p256dh: z.string(),
        auth: z.string()
      })
    });
    
    const sub = subscriptionSchema.parse(req.body);
    // Ein Gerät gehört zu einem Konto und bekommt Push aus allen seinen Teams –
    // und aus keinem, in dem nur der vorige Nutzer dieses Geräts war.
    const own = new Map(membershipsOf(req.account.id).map((m) => [m.teamId, m.personId]));
    for (const teamId of listTeamIds()) {
      const team = getTeamDb(teamId);
      const personId = own.get(teamId);
      if (!personId) {
        team.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(sub.endpoint);
        continue;
      }
      team.prepare(`
        INSERT INTO push_subscriptions (person_id, endpoint, p256dh, auth)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(endpoint) DO UPDATE SET
          person_id = excluded.person_id,
          p256dh = excluded.p256dh,
          auth = excluded.auth
      `).run(personId, sub.endpoint, sub.keys.p256dh, sub.keys.auth);
    }
    res.status(201).json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Ungültige Subscription-Daten' });
  }
});

// Endpoint to fetch public key for frontend
pushRouter.get('/vapid-public-key', requirePersonAuth, (req, res) => {
  res.json({ publicKey: vapidKeys.publicKey });
});

// Notification-Actions (Web-Push): werden vom Service Worker als Buttons
// in der Notification gerendert (Android/Chrome: max. 2, iOS: unterstützt).
// Der `action`-String wird im notificationclick-Handler ausgewertet —
// `rsvp-*`-Actions speichern die Antwort direkt, ohne App-Öffnung.
export interface PushAction {
  action: string;
  title: string;
  icon?: string;
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  actions?: PushAction[];
  /** Invite-Token, falls die Notification eine RSVP-Antwort erlaubt. */
  token?: string;
  /** Kritische Nachricht (z. B. Strafe) — durchbricht den Nicht-stören-Modus. */
  critical?: boolean;
  /** Kategorie für feinere Push-Präferenzen (siehe GET/PUT /api/public/push-prefs). */
  category?: PushCategory;
}

/** Kategorien, über die Mitglieder ihre Push-Benachrichtigungen steuern können. */
export type PushCategory = 'reminders' | 'digest' | 'invitations' | 'board' | 'penalties';

/** Nur diese Kategorien sind über die persönlichen Präferenzen abschaltbar. */
const GATED_CATEGORIES: readonly PushCategory[] = ['reminders', 'digest', 'invitations', 'board'];

/** Liefert true, wenn die Kategorie laut gespeicherten Präferenzen erlaubt ist. */
function isCategoryEnabled(prefsJson: string | null | undefined, category: PushCategory): boolean {
  if (!prefsJson) return true; // keine Einstellung = alles an
  try {
    const prefs = JSON.parse(prefsJson) as Record<string, unknown>;
    return prefs[category] !== false;
  } catch {
    return true;
  }
}

/**
 * Zentraler Gate für DND + Push-Präferenzen. Kritische Nachrichten
 * (Strafen) passieren immer; alles andere wird unterdrückt, solange
 * dnd_until in der Zukunft liegt oder die Kategorie abgeschaltet ist.
 */
function isNotificationAllowed(personId: number, payload: PushPayload): boolean {
  if (payload.critical) return true;
  const person = db.prepare('SELECT dnd_until, push_prefs FROM persons WHERE id = ?').get(personId) as any;
  if (!person) return true;
  if (person.dnd_until && new Date(person.dnd_until).getTime() > Date.now()) return false;
  if (payload.category && GATED_CATEGORIES.includes(payload.category)) {
    return isCategoryEnabled(person.push_prefs, payload.category);
  }
  return true;
}

/**
 * Nachricht fürs Gerät: nennt das Team, damit ein Klick das richtige öffnet.
 * Wer in mehreren Teams ist, sieht den Teamnamen auch im Titel.
 */
function addressed(personId: number, payload: PushPayload): string {
  const team = currentTeamId();
  const account = accountOfPerson(personId);
  if (!account || membershipsOf(account.id).length < 2) return JSON.stringify({ ...payload, team });
  const url = new URL(payload.url ?? '/', 'http://app');
  url.searchParams.set('team', team);
  const name = teamName(team);
  return JSON.stringify({ ...payload, team, title: name ? `${name}: ${payload.title}` : payload.title, url: `${url.pathname}${url.search}${url.hash}` });
}

// Helper function to send notifications
export const sendNotificationToPerson = async (personId: number, payload: PushPayload) => {
  // DND + Präferenzen zentral prüfen — das ist der eine Choke-Point, den
  // Digest, Erinnerungen und Einladungs-Stufen alle nutzen.
  if (!isNotificationAllowed(personId, payload)) {
    console.log(`[push] person=${personId} skipped title=${payload.title}`);
    return;
  }

  const subs = db.prepare('SELECT * FROM push_subscriptions WHERE person_id = ?').all(personId) as any[];
  let sent = 0;
  let dropped = 0;

  for (const sub of subs) {
    const pushSubscription = {
      endpoint: sub.endpoint,
      keys: {
        p256dh: sub.p256dh,
        auth: sub.auth
      }
    };
    try {
      await webpush.sendNotification(pushSubscription, addressed(personId, payload));
      sent += 1;
    } catch (error: any) {
      if (isGonePushSubscription(error)) {
        db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(sub.endpoint);
        dropped += 1;
        console.warn(`[push] dropped stale subscription person=${personId} status=${error.statusCode} reason=${pushErrorReason(error) ?? '-'}`);
      } else {
        console.error('Error sending push notification', error);
      }
    }
  }
  console.log(`[push] person=${personId} sent=${sent} dropped=${dropped} subs=${subs.length} title=${payload.title}`);
};

/** Push an alle Admins, deren Konto mit einem Mitgliederprofil verknüpft ist. */
export const pushToLinkedAdmins = async (payload: PushPayload) => {
  const rows = db.prepare(
    'SELECT DISTINCT person_id FROM admin_users WHERE person_id IS NOT NULL'
  ).all() as { person_id: number }[];
  await Promise.all(rows.map((row) => sendNotificationToPerson(row.person_id, payload)));
};

export const sendNotificationToAll = async (payload: PushPayload) => {
  const subs = db.prepare('SELECT * FROM push_subscriptions').all() as any[];
  // Nur gated Kategorien respektieren DND + Präferenzen pro Person. Ein
  // Broadcast ohne Kategorie (z. B. „Neues Event!“) erreicht weiterhin alle.
  const gatePerPerson = !!payload.category && GATED_CATEGORIES.includes(payload.category);

  for (const sub of subs) {
    if (gatePerPerson && !isNotificationAllowed(sub.person_id, payload)) {
      continue;
    }
    const pushSubscription = {
      endpoint: sub.endpoint,
      keys: {
        p256dh: sub.p256dh,
        auth: sub.auth
      }
    };
    try {
      await webpush.sendNotification(pushSubscription, addressed(sub.person_id, payload));
    } catch (error: any) {
      if (isGonePushSubscription(error)) {
        db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(sub.endpoint);
        console.warn(`[push] dropped stale subscription person=${sub.person_id} status=${error.statusCode} reason=${pushErrorReason(error) ?? '-'}`);
      } else {
        console.error('Error sending push notification', error);
      }
    }
  }
};
