import { Router } from 'express';
import type { EventTypeDef } from '../../lib/eventTypes.ts';
import { saveEventTypes } from '../../services/eventTypeService.ts';
import { describePenalty } from '../../lib/penaltyCatalog.ts';
import { db, encrypt, decrypt } from '../../db/index.ts';
import bcrypt from '../bcryptCompat.ts';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { z } from 'zod';
import QRCode from 'qrcode';
import { JWT_SECRET, isProd, logAudit, requireAuth, requireFullAdmin, hashToken, awardXP, generateSecretBase32, verifyTOTP, calculateAchievementsForPerson, calculateRankForAchievements, geocodeLocation, HAS_APP_ACCOUNT_SQL, personHasAppAccount } from '../helpers.ts';
import { z as zod } from 'zod';
import { normalizeLoginIdentifier } from '../../lib/authIdentifiers.ts';
import { isAdminLoginIdentifierAvailable, isPersonLoginIdentifierAvailable } from '../../lib/loginLookup.ts';
import { createDatabaseBackup, listDatabaseBackups } from '../../services/backupService.ts';

// SECURITY: zod schemas for routes that previously took unvalidated req.body
const archiveSchema = zod.object({
  is_archived: zod.boolean({ invalid_type_error: 'is_archived muss boolean sein' }),
});
import { sendNotificationToPerson } from './push.ts';
import {
  penaltyCatalogSchema,
  issuePenaltySchema,
  penaltyStatusSchema,
  supportPointInviteSchema,
  supportPointMembersSchema,
  supportPointSchema,
  eventSchema,
  eventTypesSchema,
  invitationStepSchema,
  inviteSchema,
  bulkInviteSchema,
  inviteToAllEventsSchema,
  personSchema,
  checklistSchema,
  pollSchema,
  messageSchema,
  settingsSchema,
  sanitizeText,
  strongPassword,
} from '../schemas.ts';
import {
  issuePenalties,
  listPenalties,
  PenaltyError,
  setPenaltyStatus,
} from '../../services/penaltyService.ts';
import {
  createPenaltyCatalogEntry,
  deletePenaltyCatalogEntry,
  listPenaltyCatalog,
  PenaltyCatalogError,
  updatePenaltyCatalogEntry,
  type PenaltyCatalogInput,
} from '../../services/penaltyCatalogService.ts';
import {
  addMembersToSupportPoint,
  inviteSupportPointsToEvent,
  removeMemberFromSupportPoint,
  SupportPointInviteError,
} from '../supportPoints.ts';
import { guestAdminRouter } from './guestLinks.ts';
import {
  registerAdminEventVisibility,
  eventVisibleTo,
  viewerForAdmin,
  visibilityParams,
  visibleEventPredicate,
} from '../eventVisibility.ts';

export const adminRouter = Router();


adminRouter.use(requireAuth);

// Neue Events: fremde Admins bekommen 404, auch bei direkter ID. Altbestand (kein Ersteller) bleibt offen.
registerAdminEventVisibility(adminRouter, db);
adminRouter.use(requireFullAdmin);

// CSRF protection for state-changing operations
adminRouter.use((req: any, res: any, next: any) => {
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
    const csrfToken = req.headers['x-csrf-token'];
    const origin = req.headers['origin'] || req.headers['referer'];

    if (!origin && !csrfToken) {
      return res.status(403).json({ error: 'CSRF protection: Origin or X-CSRF-Token required' });
    }

    if (isProd && origin && !origin.includes(req.get('host'))) {
      return res.status(403).json({ error: 'CSRF protection: Invalid origin' });
    }
  }
  next();
});

adminRouter.use('/events/:eventId/guest-link', guestAdminRouter);

// Events
adminRouter.get('/events', (req: any, res) => {
  const viewer = viewerForAdmin(db, req.admin.id);
  const events = db.prepare(`
    SELECT 
      e.*,
      COUNT(i.id) as total_invites,
      COUNT(CASE WHEN i.status = 'yes' THEN 1 END) as yes_count
    FROM events e
    LEFT JOIN invitees i ON e.id = i.event_id
    WHERE ${visibleEventPredicate('e')}
    GROUP BY e.id
    ORDER BY e.date ASC
  `).all(...visibilityParams(viewer));
  res.json(events);
});
adminRouter.post('/events', async (req, res) => {
  try {
    const { title, description, date, location, meeting_point, response_deadline, type, route_link, recurrence_pattern, calendar_alarms } = eventSchema.parse(req.body);

    const eventDate = new Date(date);
    const now = new Date();
    
    if (eventDate < now) {
      return res.status(400).json({ error: 'Das Event-Datum darf nicht in der Vergangenheit liegen' });
    }
    
    if (response_deadline) {
      const deadlineDate = new Date(response_deadline);
      if (deadlineDate < now) {
        return res.status(400).json({ error: 'Die Antwortfrist darf nicht in der Vergangenheit liegen' });
      }
      if (deadlineDate > eventDate) {
        return res.status(400).json({ error: 'Die Antwortfrist darf nicht nach dem Event-Datum liegen' });
      }
    }

    const coords = location ? await geocodeLocation(location) : null;
    const creator = db.prepare('SELECT person_id FROM admin_users WHERE id = ?').get((req as any).admin.id) as { person_id: number | null } | undefined;
    const stmt = db.prepare('INSERT INTO events (title, description, date, location, meeting_point, response_deadline, type, latitude, longitude, route_link, recurrence_pattern, calendar_alarms, created_by_admin_id, created_by_person_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const info = stmt.run(title, description || null, date, location, meeting_point || null, response_deadline || null, type, coords?.lat || null, coords?.lon || null, route_link || null, recurrence_pattern || null, calendar_alarms ? JSON.stringify(calendar_alarms) : null, (req as any).admin.id, creator?.person_id ?? null);

    res.json({ id: info.lastInsertRowid });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});
// GET /api/admin/events/suggestions — get suggestions for admin review
adminRouter.get('/events/suggestions', requireFullAdmin, (req, res) => {
  try {
    const suggestions = db.prepare(`
      SELECT s.*, p.name as creator_name, p.username as creator_username
      FROM event_suggestions s
      JOIN persons p ON s.creator_person_id = p.id
      ORDER BY s.created_at DESC
    `).all();
    res.json(suggestions);
  } catch (e) {
    res.status(500).json({ error: 'Vorschläge konnten nicht geladen werden' });
  }
});

// PUT /api/admin/events/suggestions/:id/approve — approve suggestion and create event
adminRouter.put('/events/suggestions/:id/approve', requireFullAdmin, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const suggestion = db.prepare('SELECT * FROM event_suggestions WHERE id = ?').get(id) as any;
    if (!suggestion) return res.status(404).json({ error: 'Vorschlag nicht gefunden' });
    if (suggestion.status !== 'pending') return res.status(400).json({ error: 'Vorschlag wurde bereits bearbeitet' });

    // Update suggestion status
    db.prepare('UPDATE event_suggestions SET status = ? WHERE id = ?').run('approved', id);

    // Create the event
    const eventDate = suggestion.proposed_date || new Date(Date.now() + 7 * 86400000).toISOString();
    const approverId = (req as any).admin?.id ?? null;
    const approver = approverId
      ? db.prepare('SELECT person_id FROM admin_users WHERE id = ?').get(approverId) as { person_id: number | null } | undefined
      : undefined;
    const eventInfo = db.prepare(`
      INSERT INTO events (title, description, date, location, meeting_point, type, latitude, longitude, recurrence_pattern, created_by_admin_id, created_by_person_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      suggestion.title,
      suggestion.description || 'Ein von einem Mitglied vorgeschlagenes Event.',
      eventDate,
      suggestion.location || 'Noch offen',
      null, // meeting_point
      suggestion.type || 'event',
      null, // latitude
      null, // longitude
      suggestion.recurrence_pattern || null,
      approverId,
      approver?.person_id ?? null
    );
    const eventId = eventInfo.lastInsertRowid;

    // Create notification for the creator
    db.prepare(`
      INSERT INTO notifications (user_type, user_id, title, message, link)
      VALUES ('person', ?, 'Vorschlag angenommen! 🎉', ?, ?)
    `).run(
      suggestion.creator_person_id,
      `Dein Vorschlag „${suggestion.title}“ wurde angenommen und geplant!`,
      '/dashboard'
    );

    sendNotificationToPerson(suggestion.creator_person_id, {
      title: 'Vorschlag angenommen! 🎉',
      body: `Dein Vorschlag „${suggestion.title}“ wurde angenommen und geplant!`,
      url: '/dashboard',
    }).catch(console.error);

    // Also auto-invite the creator to this event
    const token = crypto.randomBytes(16).toString('hex');
    const person = db.prepare('SELECT name FROM persons WHERE id = ?').get(suggestion.creator_person_id) as any;
    db.prepare(`
      INSERT INTO invitees (event_id, person_id, name_snapshot, token, status)
      VALUES (?, ?, ?, ?, 'yes')
    `).run(eventId, suggestion.creator_person_id, person?.name || 'Ersteller', token);

    res.json({ success: true, eventId });
  } catch (e) {
    res.status(500).json({ error: 'Vorschlag konnte nicht freigegeben werden' });
  }
});

// PUT /api/admin/events/suggestions/:id/reject — reject suggestion
adminRouter.put('/events/suggestions/:id/reject', requireFullAdmin, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const suggestion = db.prepare('SELECT * FROM event_suggestions WHERE id = ?').get(id) as any;
    if (!suggestion) return res.status(404).json({ error: 'Vorschlag nicht gefunden' });
    if (suggestion.status !== 'pending') return res.status(400).json({ error: 'Vorschlag wurde bereits bearbeitet' });

    // Update status
    db.prepare('UPDATE event_suggestions SET status = ? WHERE id = ?').run('rejected', id);

    // Notify creator
    db.prepare(`
      INSERT INTO notifications (user_type, user_id, title, message, link)
      VALUES ('person', ?, 'Vorschlag abgelehnt 😔', ?, '/dashboard')
    `).run(
      suggestion.creator_person_id,
      `Dein Vorschlag „${suggestion.title}“ wurde leider abgelehnt.`,
      '/dashboard'
    );

    sendNotificationToPerson(suggestion.creator_person_id, {
      title: 'Vorschlag abgelehnt 😔',
      body: `Dein Vorschlag „${suggestion.title}“ wurde leider abgelehnt.`,
      url: '/dashboard',
    }).catch(console.error);

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Vorschlag konnte nicht abgelehnt werden' });
  }
});

adminRouter.get('/events/:id', (req, res) => {
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });
  res.json(event);
});
// Feedback (Sterne + Kommentar), das Mitglieder nach einer Aktion abgeben.
adminRouter.get('/events/:id/ratings', (req, res) => {
  const ratings = db.prepare(`
    SELECT r.id, r.stars, r.comment, r.created_at, r.person_id, p.name
    FROM event_ratings r
    LEFT JOIN persons p ON p.id = r.person_id
    WHERE r.event_id = ?
    ORDER BY r.created_at DESC
  `).all(req.params.id) as Array<{ stars: number }>;
  const count = ratings.length;
  const distribution = [1, 2, 3, 4, 5].map((stars) => ({
    stars,
    count: ratings.filter((r) => r.stars === stars).length,
  }));
  const average = count ? Math.round((ratings.reduce((sum, r) => sum + r.stars, 0) / count) * 10) / 10 : null;
  res.json({ count, average, distribution, ratings });
});

adminRouter.put('/events/:id', async (req, res) => {
  try {
    const { title, description, date, location, meeting_point, response_deadline, type, route_link, recurrence_pattern, recurrence_until, calendar_alarms } = eventSchema.parse(req.body);

    // Get existing event to check for changes
    const existingEvent = db.prepare('SELECT * FROM events WHERE id = ?').get(req.params.id) as any;
    if (!existingEvent) return res.status(404).json({ error: 'Event not found' });

    const coords = location !== existingEvent.location ? await geocodeLocation(location) : { lat: existingEvent.latitude, lon: existingEvent.longitude };

    // Ein Formular, das route_link gar nicht kennt, wuerde einen gesetzten
    // Link sonst stillschweigend loeschen. Fehlt der Key komplett, bleibt der
    // bestehende Wert stehen; ein explizit leerer Wert loescht weiterhin.
    const nextRouteLink = req.body?.route_link === undefined ? existingEvent.route_link ?? null : route_link;

    // Gleiches Muster fuer die Serien-Felder: nicht gesendet = bestehenden
    // Wert behalten (aeltere Clients/Formulare wuerden die Serie sonst still
    // und ohne Absicht entfernen).
    const nextRecurrencePattern = req.body?.recurrence_pattern === undefined ? existingEvent.recurrence_pattern ?? null : recurrence_pattern ?? null;
    const nextRecurrenceUntil = req.body?.recurrence_until === undefined ? existingEvent.recurrence_until ?? null : recurrence_until ?? null;

    // iCal-Erinnerungen: nicht gesendet = bestehenden Wert behalten.
    const nextCalendarAlarms = req.body?.calendar_alarms === undefined
      ? existingEvent.calendar_alarms ?? null
      : calendar_alarms ? JSON.stringify(calendar_alarms) : null;

    const stmt = db.prepare('UPDATE events SET title = ?, description = ?, date = ?, location = ?, meeting_point = ?, response_deadline = ?, type = ?, latitude = ?, longitude = ?, route_link = ?, recurrence_pattern = ?, recurrence_until = ?, calendar_alarms = ? WHERE id = ?');
    stmt.run(title, description || null, date, location, meeting_point || null, response_deadline || null, type, coords?.lat || null, coords?.lon || null, nextRouteLink, nextRecurrencePattern, nextRecurrenceUntil, nextCalendarAlarms, req.params.id);
    
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});
adminRouter.delete('/events/:id', (req, res) => {
  db.prepare('DELETE FROM events WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// Event Invites
adminRouter.get('/events/:id/invites', (req, res) => {
  // has_profile/has_push: ob eine Erinnerung per App/Push ankommt
  // (additive Felder; Alt-Einladungen ohne App-Konto zeigen „Kein Profil“).
  const invites = db.prepare(`
    SELECT i.*, p.name as current_name,
      CASE WHEN ${HAS_APP_ACCOUNT_SQL} THEN 1 ELSE 0 END AS has_profile,
      CASE WHEN EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.person_id = i.person_id) THEN 1 ELSE 0 END AS has_push
    FROM invitees i 
    LEFT JOIN persons p ON i.person_id = p.id 
    WHERE i.event_id = ?
  `).all(req.params.id);
  res.json(invites);
});

// Invitation Steps
adminRouter.get('/events/:id/invitation-steps', (req, res) => {
  const steps = db.prepare('SELECT * FROM event_invitation_steps WHERE event_id = ? ORDER BY scheduled_at ASC').all(req.params.id);
  res.json(steps);
});

adminRouter.post('/events/:id/invitation-steps', (req, res) => {
  try {
    const { name, message, scheduled_at } = invitationStepSchema.parse(req.body);
    const stmt = db.prepare('INSERT INTO event_invitation_steps (event_id, name, message, scheduled_at) VALUES (?, ?, ?, ?)');
    const info = stmt.run(req.params.id, name, message, scheduled_at || null);
    logAudit('admin', req.admin.id, 'INVITATION_STEP_CREATED', { event_id: req.params.id, step_id: info.lastInsertRowid }, req.ip);
    res.json({ id: info.lastInsertRowid });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Fehler beim Erstellen des Einladungsschritts' });
  }
});

adminRouter.put('/events/:id/invitation-steps/:stepId', (req, res) => {
  try {
    const { name, message, scheduled_at } = invitationStepSchema.parse(req.body);
    const stmt = db.prepare('UPDATE event_invitation_steps SET name = ?, message = ?, scheduled_at = ? WHERE id = ? AND event_id = ?');
    stmt.run(name, message, scheduled_at || null, req.params.stepId, req.params.id);
    logAudit('admin', req.admin.id, 'INVITATION_STEP_UPDATED', { event_id: req.params.id, step_id: req.params.stepId }, req.ip);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Fehler beim Aktualisieren des Einladungsschritts' });
  }
});

adminRouter.delete('/events/:id/invitation-steps/:stepId', (req, res) => {
  db.prepare('DELETE FROM event_invitation_steps WHERE id = ? AND event_id = ?').run(req.params.stepId, req.params.id);
  logAudit('admin', req.admin.id, 'INVITATION_STEP_DELETED', { event_id: req.params.id, step_id: req.params.stepId }, req.ip);
  res.json({ success: true });
});

adminRouter.post('/events/:id/invitation-steps/:stepId/trigger', (req, res) => {
  try {
    const step = db.prepare('SELECT * FROM event_invitation_steps WHERE id = ? AND event_id = ?').get(req.params.stepId, req.params.id) as any;
    if (!step) return res.status(404).json({ error: 'Schritt nicht gefunden' });

    // Logic to send invitations to all invitees of this event
    const invitees = db.prepare('SELECT p.id, p.password_hash FROM invitees i JOIN persons p ON i.person_id = p.id WHERE i.event_id = ?').all(req.params.id) as any[];
    const event = db.prepare('SELECT title FROM events WHERE id = ?').get(req.params.id) as any;

    const insertNotif = db.prepare(`
      INSERT INTO notifications (user_type, user_id, title, message, link)
      VALUES ('person', ?, ?, ?, ?)
    `);

    let notified = 0;
    db.transaction(() => {
      for (const invitee of invitees) {
        if (personHasAppAccount(invitee.id)) {
          notified++;
          insertNotif.run(invitee.id, step.name, step.message, `/events/${req.params.id}`);
          sendNotificationToPerson(invitee.id, {
            title: step.name,
            body: step.message,
            url: `/events/${req.params.id}`,
            category: 'invitations',
          }).catch(console.error);
        }
      }
      db.prepare('UPDATE event_invitation_steps SET sent_at = CURRENT_TIMESTAMP WHERE id = ?').run(req.params.stepId);
    })();

    res.json({ success: true, notified, without_profile: invitees.length - notified });
  } catch (e: any) {
    res.status(400).json({ error: 'Fehler beim Auslösen des Einladungsschritts' });
  }
});

adminRouter.put('/events/:id/archive', (req, res) => {
  try {
    // SECURITY: validate body. req.body.is_archived must be a boolean —
    // a non-boolean could lead to SQL/type confusion in prepared statements.
    const { is_archived } = archiveSchema.parse({ is_archived: req.body?.is_archived });
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Ungültige Event-ID' });
    db.prepare('UPDATE events SET is_archived = ? WHERE id = ?').run(is_archived ? 1 : 0, id);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Anfrage' });
  }
});

adminRouter.post('/events/:id/invites', (req, res) => {
  try {
    const { person_id } = inviteSchema.parse(req.body);
    const person = db.prepare('SELECT name, password_hash FROM persons WHERE id = ?').get(person_id) as any;
    if (!person) return res.status(404).json({ error: 'Person not found' });
    // Ohne App-Profil keine Einladung: Rückmeldungen gibt es nur noch in der
    // App (die öffentlichen Einladungslinks sind abgeschafft).
    if (!personHasAppAccount(person_id)) {
      return res.status(400).json({ error: `${person.name} hat noch kein App-Profil – schick zuerst den Onboarding-Link (Einstellungen → System → Einladungs-Links).` });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const stmt = db.prepare('INSERT INTO invitees (event_id, person_id, name_snapshot, token) VALUES (?, ?, ?, ?)');
    const info = stmt.run(req.params.id, person_id, person.name, token);

    {
      const event = db.prepare('SELECT title FROM events WHERE id = ?').get(req.params.id) as any;
      db.prepare(`
        INSERT INTO notifications (user_type, user_id, title, message, link)
        VALUES ('person', ?, ?, ?, ?)
      `).run(person_id, 'Neue Einladung', `Du wurdest zu "${event.title}" eingeladen.`, `/events/${req.params.id}`);

      // Zusätzlich als Web-Push aufs Handy (falls Push aktiviert ist).
      sendNotificationToPerson(person_id, {
        title: 'Neue Einladung',
        body: `Du wurdest zu "${event.title}" eingeladen.`,
        url: `/events/${req.params.id}`,
        category: 'invitations',
      }).catch(console.error);
    }

    res.json({ id: info.lastInsertRowid, token, has_profile: true });
  } catch (e: any) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(400).json({ error: 'Person ist bereits eingeladen' });
    }
    res.status(400).json({ error: 'Ungültige Eingabedaten' });
  }
});
adminRouter.post('/events/:id/invites/bulk', (req, res) => {
  try {
    const { person_ids } = bulkInviteSchema.parse(req.body);
    const eventId = req.params.id;

    const insert = db.prepare('INSERT INTO invitees (event_id, person_id, name_snapshot, token) VALUES (?, ?, ?, ?)');
    const insertNotif = db.prepare(`
      INSERT INTO notifications (user_type, user_id, title, message, link)
      VALUES ('person', ?, ?, ?, ?)
    `);
    let addedCount = 0;
    const noProfileNames: string[] = [];

    const event = db.prepare('SELECT title FROM events WHERE id = ?').get(eventId) as any;

    db.transaction(() => {
      for (const person_id of person_ids) {
        const existing = db.prepare('SELECT 1 FROM invitees WHERE event_id = ? AND person_id = ?').get(eventId, person_id);
        if (!existing) {
          const person = db.prepare('SELECT name, password_hash FROM persons WHERE id = ?').get(person_id) as any;
          if (person) {
            // Ohne App-Profil wird niemand mehr eingeladen (nur noch Antworten in der App).
            if (!personHasAppAccount(person_id)) {
              noProfileNames.push(person.name);
              continue;
            }
            const token = crypto.randomBytes(32).toString('hex');
            insert.run(eventId, person_id, person.name, token);
            insertNotif.run(person_id, 'Neue Einladung', `Du wurdest zu "${event.title}" eingeladen.`, `/events/${eventId}`);
            sendNotificationToPerson(person_id, {
              title: 'Neue Einladung',
              body: `Du wurdest zu "${event.title}" eingeladen.`,
              url: `/events/${eventId}`,
              category: 'invitations',
            }).catch(console.error);
            addedCount++;
          }
        }
      }
    })();

    // no_profile_names bleibt aus Kompatibilität; jetzt = übersprungen.
    res.json({ success: true, count: addedCount, no_profile_names: noProfileNames, skipped_without_profile: noProfileNames });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

/**
 * POST /api/admin/persons/:id/invite-all-events
 *
 * Invite a single person to every event (default: future events only).
 * Mirrors the bulk-invite endpoint's insert + notify pattern, but
 * iterates over events instead of persons.
 *
 * Body: { include_past?: boolean }
 *
 * Skips events the person is already invited to (idempotent).
 * Skips events the person has already responded to (we don't
 * re-invite someone who already RSVP'd, even if the response is 'no').
 */
adminRouter.post('/persons/:id/invite-all-events', (req, res) => {
  try {
    const personId = Number(req.params.id);
    if (!Number.isInteger(personId) || personId <= 0) {
      return res.status(400).json({ error: 'Ungültige Personen-ID' });
    }
    const { include_past } = inviteToAllEventsSchema.parse(req.body ?? {});

    const person = db.prepare('SELECT id, name, password_hash FROM persons WHERE id = ?').get(personId) as any;
    if (!person) return res.status(404).json({ error: 'Person nicht gefunden' });
    if (!personHasAppAccount(personId)) {
      return res.status(400).json({ error: `${person.name} hat noch kein App-Profil – schick zuerst den Onboarding-Link (Einstellungen → System → Einladungs-Links).` });
    }

    // Build the events query.
    // "Future" = event date is today or later, in the local timezone.
    // The events.date column stores ISO date (YYYY-MM-DD) or ISO datetime.
    const viewer = viewerForAdmin(db, (req as any).admin.id);
    const events = db.prepare(
      include_past
        ? `SELECT id, title, date FROM events e WHERE ${visibleEventPredicate('e')} ORDER BY date ASC`
        : `SELECT id, title, date FROM events e
           WHERE date(datetime(date)) >= date('now', 'localtime')
             AND ${visibleEventPredicate('e')}
           ORDER BY date ASC`
    ).all(...visibilityParams(viewer)) as { id: number; title: string; date: string }[];

    if (events.length === 0) {
      return res.json({ success: true, count: 0, skipped: 0, total: 0, no_profile: false });
    }

    const insertInvite = db.prepare(
      'INSERT INTO invitees (event_id, person_id, name_snapshot, token) VALUES (?, ?, ?, ?)'
    );
    const insertNotif = db.prepare(
      `INSERT INTO notifications (user_type, user_id, title, message, link)
       VALUES ('person', ?, ?, ?, ?)`
    );
    const isInvited = db.prepare(
      'SELECT 1 FROM invitees WHERE event_id = ? AND person_id = ?'
    );
    // Responses are stored on the invitee row itself. The status
    // column defaults to 'pending' on insert and only changes to
    // 'yes' / 'no' / 'maybe' when the person actively RSVP'd. We
    // don't re-invite someone who already responded, even if they
    // declined.
    const hasResponded = db.prepare(
      `SELECT 1 FROM invitees
       WHERE event_id = ? AND person_id = ?
         AND status IS NOT NULL AND status != 'pending'`
    );

    let added = 0;
    let skipped = 0;
    const titles: string[] = [];

    db.transaction(() => {
      for (const ev of events) {
        // Idempotency: skip if already invited or already responded.
        if (isInvited.get(ev.id, personId) || hasResponded.get(ev.id, personId)) {
          skipped++;
          continue;
        }
        const token = crypto.randomBytes(32).toString('hex');
        insertInvite.run(ev.id, personId, person.name, token);
        {
          insertNotif.run(
            personId,
            'Neue Einladung',
            `Du wurdest zu "${ev.title}" eingeladen.`,
            `/events/${ev.id}`
          );
          sendNotificationToPerson(personId, {
            title: 'Neue Einladung',
            body: `Du wurdest zu "${ev.title}" eingeladen.`,
            url: `/events/${ev.id}`,
            category: 'invitations',
          }).catch(console.error);
        }
        added++;
        titles.push(ev.title);
      }
    })();

    logAudit('admin', req.admin?.id, 'PERSON_INVITED_TO_ALL', {
      personId,
      personName: person.name,
      added,
      skipped,
      includePast: !!include_past,
    }, req.ip);

    res.json({
      success: true,
      count: added,
      skipped,
      total: events.length,
      titles,
      no_profile: false,
    });
  } catch (e: any) {
    if (e.errors) {
      return res.status(400).json({ error: e.errors[0]?.message || 'Ungültige Eingabedaten' });
    }
    res.status(500).json({ error: 'Ein interner Fehler ist aufgetreten.' });
  }
});

adminRouter.post('/events/:id/invites/:inviteId/resend', (req, res) => {
  try {
    const invitee = db.prepare(`
      SELECT i.*, e.title, p.password_hash
      FROM invitees i 
      JOIN events e ON i.event_id = e.id 
      JOIN persons p ON i.person_id = p.id
      WHERE i.id = ? AND i.event_id = ?
    `).get(req.params.inviteId, req.params.id) as any;

    if (!invitee) return res.status(404).json({ error: 'Einladung nicht gefunden' });

    if (!personHasAppAccount(invitee.person_id)) {
      return res.status(400).json({ error: 'Person hat noch kein App-Profil und kann nicht erinnert werden.' });
    }

    db.prepare(`
      INSERT INTO notifications (user_type, user_id, title, message, link)
      VALUES ('person', ?, ?, ?, ?)
    `).run(invitee.person_id, 'Erinnerung: Einladung', `Du bist noch zu "${invitee.title}" eingeladen.`, `/events/${invitee.event_id}`);

    sendNotificationToPerson(invitee.person_id, {
      title: 'Erinnerung: Einladung',
      body: `Du bist noch zu "${invitee.title}" eingeladen.`,
      url: `/events/${invitee.event_id}`,
      category: 'reminders',
    }).catch(console.error);

    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: 'Fehler beim erneuten Senden' });
  }
});

adminRouter.post('/events/:id/remind-pending', (req, res) => {
  try {
    const invitees = db.prepare(`
      SELECT i.person_id, i.token, p.password_hash
      FROM invitees i 
      JOIN persons p ON i.person_id = p.id 
      WHERE i.event_id = ? AND (i.status = 'pending' OR i.status IS NULL)
    `).all(req.params.id) as any[];
    
    const event = db.prepare('SELECT title FROM events WHERE id = ?').get(req.params.id) as any;

    const insertNotif = db.prepare(`
      INSERT INTO notifications (user_type, user_id, title, message, link)
      VALUES ('person', ?, ?, ?, ?)
    `);

    let notified = 0;
    db.transaction(() => {
      for (const invitee of invitees) {
        if (personHasAppAccount(invitee.person_id)) {
          notified++;
          insertNotif.run(invitee.person_id, 'Erinnerung: Abstimmung', `Bitte gib noch deine Rückmeldung zu "${event.title}" ab.`, `/events/${req.params.id}`);
          sendNotificationToPerson(invitee.person_id, {
            title: 'Erinnerung: Abstimmung',
            body: `Bitte gib noch deine Rückmeldung zu "${event.title}" ab.`,
            url: `/events/${req.params.id}`,
            category: 'reminders',
          }).catch(console.error);
        }
      }
    })();

    // count bleibt für Rückwärtskompatibilität (= alle Offenen);
    // notified/without_profile sagen, wer wirklich erreicht wurde.
    res.json({ success: true, count: invitees.length, notified, without_profile: invitees.length - notified });
  } catch (e: any) {
    res.status(400).json({ error: 'Fehler beim Senden der Erinnerungen' });
  }
});

adminRouter.delete('/events/:id/invites/:inviteId', (req, res) => {
  db.prepare('DELETE FROM invitees WHERE id = ? AND event_id = ?').run(req.params.inviteId, req.params.id);
  res.json({ success: true });
});

adminRouter.put('/events/:id/invites/:inviteId/status', (req, res) => {
  try {
    // SECURITY: zod validation. The manual whitelist was OK but zod gives
    // us a single source of truth and rejects unexpected keys.
    const { status } = zod.object({
      status: zod.enum(['yes', 'no', 'maybe', 'pending'], {
        errorMap: () => ({ message: 'Ungültiger Status' }),
      }),
    }).parse(req.body);
    const eventId = parseInt(req.params.id, 10);
    const inviteId = parseInt(req.params.inviteId, 10);
    if (!Number.isFinite(eventId) || !Number.isFinite(inviteId)) {
      return res.status(400).json({ error: 'Ungültige ID' });
    }
    db.prepare('UPDATE invitees SET status = ?, responded_at = CURRENT_TIMESTAMP WHERE id = ? AND event_id = ?').run(status, inviteId, eventId);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Fehler beim Aktualisieren des Status' });
  }
});

adminRouter.get('/persons', requireFullAdmin, (req, res) => {
  const persons = db.prepare(`
    SELECT 
      p.id, p.name, p.username, p.email, p.notes, p.created_at, p.equipped_title, p.equipped_calling_card, p.coins,
      CASE WHEN ${HAS_APP_ACCOUNT_SQL} THEN 1 ELSE 0 END AS has_profile
    FROM persons p
    WHERE p.deleted_at IS NULL
    ORDER BY p.name ASC
  `).all() as any[];
  const enriched = persons.map(p => {
    const achievements = calculateAchievementsForPerson(p.id);
    const rank = calculateRankForAchievements(achievements.length);
    return { ...p, achievements, rank };
  });
  res.json(enriched);
});
adminRouter.post('/persons', requireFullAdmin, (req, res) => {
  try {
    const { name, username, email, notes } = personSchema.parse(req.body);
    if (!isPersonLoginIdentifierAvailable(db, name) || (username && !isPersonLoginIdentifierAvailable(db, username))) {
      return res.status(409).json({ error: 'Benutzername oder Anzeigename bereits vergeben' });
    }
    const stmt = db.prepare('INSERT INTO persons (name, username, email, notes) VALUES (?, ?, ?, ?)');
    const info = stmt.run(name, username || null, email ? encrypt(email) : null, notes ? encrypt(notes) : null);
    res.json({ id: info.lastInsertRowid });
  } catch (e: any) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(400).json({ error: 'Benutzername oder E-Mail bereits vergeben' });
    }
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});
adminRouter.put('/persons/:id', requireFullAdmin, (req, res) => {
  try {
    const { name, username, email, notes } = personSchema.parse(req.body);
    const personId = Number(req.params.id);
    if (!isPersonLoginIdentifierAvailable(db, name, personId) || (username && !isPersonLoginIdentifierAvailable(db, username, personId))) {
      return res.status(409).json({ error: 'Benutzername oder Anzeigename bereits vergeben' });
    }
    const stmt = db.prepare('UPDATE persons SET name = ?, username = ?, email = ?, notes = ? WHERE id = ?');
    stmt.run(name, username || null, email ? encrypt(email) : null, notes ? encrypt(notes) : null, req.params.id);
    res.json({ success: true });
  } catch (e: any) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(400).json({ error: 'Benutzername oder E-Mail bereits vergeben' });
    }
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});
adminRouter.delete('/persons/:id', requireFullAdmin, (req, res) => {
  db.prepare('DELETE FROM persons WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// ==================== STRAFENKATALOG ====================

function sendPenaltyCatalogError(res: any, error: unknown, fallback: string) {
  if (error instanceof PenaltyCatalogError) {
    return res.status(error.status).json({ error: error.message });
  }
  const issue = (error as any)?.errors?.[0]?.message;
  if (issue) return res.status(400).json({ error: issue });
  console.error(`[penalty-catalog] ${fallback}:`, error);
  return res.status(500).json({ error: fallback });
}

function parseCatalogId(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new PenaltyCatalogError(400, 'Ungültige Katalog-ID');
  return id;
}

// GET /api/admin/penalty-catalog — alle Einträge inkl. inaktiver
adminRouter.get('/penalty-catalog', requireFullAdmin, (_req, res) => {
  res.json(listPenaltyCatalog(db, { includeInactive: true }));
});

// POST /api/admin/penalty-catalog — Eintrag anlegen
adminRouter.post('/penalty-catalog', requireFullAdmin, (req: any, res) => {
  try {
    const data = penaltyCatalogSchema.parse(req.body) as PenaltyCatalogInput;
    const id = createPenaltyCatalogEntry(db, data);
    logAudit('admin', req.admin?.id ?? null, 'PENALTY_CATALOG_CREATED', { catalog_id: id, title: data.title }, req.ip);
    res.json({ id });
  } catch (e) {
    sendPenaltyCatalogError(res, e, 'Katalogeintrag konnte nicht angelegt werden');
  }
});

// PUT /api/admin/penalty-catalog/:id — Eintrag ändern (inkl. aktiv/inaktiv)
adminRouter.put('/penalty-catalog/:id', requireFullAdmin, (req: any, res) => {
  try {
    const id = parseCatalogId(req.params.id);
    const data = penaltyCatalogSchema.parse(req.body) as PenaltyCatalogInput;
    updatePenaltyCatalogEntry(db, id, data);
    logAudit('admin', req.admin?.id ?? null, 'PENALTY_CATALOG_UPDATED', { catalog_id: id, title: data.title, is_active: data.is_active }, req.ip);
    res.json({ success: true });
  } catch (e) {
    sendPenaltyCatalogError(res, e, 'Katalogeintrag konnte nicht gespeichert werden');
  }
});

// DELETE /api/admin/penalty-catalog/:id — Eintrag löschen (vergebene Strafen behalten ihren Snapshot)
adminRouter.delete('/penalty-catalog/:id', requireFullAdmin, (req: any, res) => {
  try {
    const id = parseCatalogId(req.params.id);
    deletePenaltyCatalogEntry(db, id);
    logAudit('admin', req.admin?.id ?? null, 'PENALTY_CATALOG_DELETED', { catalog_id: id }, req.ip);
    res.json({ success: true });
  } catch (e) {
    sendPenaltyCatalogError(res, e, 'Katalogeintrag konnte nicht gelöscht werden');
  }
});

// ==================== STRAFEN (vergebene Katalogeinträge) ====================

function sendPenaltyError(res: any, error: unknown, fallback: string) {
  if (error instanceof PenaltyError) {
    return res.status(error.status).json({ error: error.message });
  }
  const issue = (error as any)?.errors?.[0]?.message;
  if (issue) return res.status(400).json({ error: issue });
  console.error(`[penalties] ${fallback}:`, error);
  return res.status(500).json({ error: fallback });
}

// GET /api/admin/penalties?status=open|done|all — vergebene Strafen
adminRouter.get('/penalties', requireFullAdmin, (req: any, res) => {
  const raw = String(req.query.status ?? 'open');
  const status = raw === 'done' || raw === 'all' ? raw : 'open';
  res.json(listPenalties(db, { status, adminId: req.admin?.id ?? null }, decrypt));
});

// POST /api/admin/penalties — Katalogeintrag an Mitglieder vergeben
adminRouter.post('/penalties', requireFullAdmin, (req: any, res) => {
  try {
    const data = issuePenaltySchema.parse(req.body);
    const adminId = req.admin?.id ?? null;
    const result = issuePenalties(
      db,
      {
        personIds: data.person_ids,
        catalogId: data.catalog_id,
        eventId: data.event_id ?? null,
        note: data.note ?? null,
        adminId,
      },
      encrypt,
    );

    const message = describePenalty({
      title: result.title,
      in_kind_penalty: result.inKindPenalty,
      amount_cents: result.amountCents,
    });
    for (const person of result.persons) {
      try {
        logAudit('admin', adminId, 'PENALTY_ISSUED', {
          person_id: person.id,
          person_name: person.name,
          catalog_id: data.catalog_id,
          title: result.title,
          event_id: data.event_id ?? null,
        }, req.ip);
        db.prepare(`
          INSERT INTO notifications (user_type, user_id, title, message, link)
          VALUES ('person', ?, 'Strafe erhalten', ?, '/profil')
        `).run(person.id, message);
        sendNotificationToPerson(person.id, {
          title: 'Strafe erhalten',
          body: message,
          url: '/profil',
          critical: true,
          category: 'penalties',
        }).catch(console.error);
      } catch (notificationError) {
        console.error(`[Strafe] Benachrichtigung für Person ${person.id} fehlgeschlagen:`, notificationError);
      }
    }

    res.json({ success: true, created: result.created });
  } catch (e) {
    sendPenaltyError(res, e, 'Strafe konnte nicht vergeben werden');
  }
});

// PATCH /api/admin/penalties/:id — Status: open | done (erledigt) | revoked (aufgehoben)
adminRouter.patch('/penalties/:id', requireFullAdmin, (req: any, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new PenaltyError(400, 'Ungültige ID');
    const { status } = penaltyStatusSchema.parse(req.body);
    const adminId = req.admin?.id ?? null;
    const row = setPenaltyStatus(db, id, status, adminId);
    logAudit('admin', adminId, 'PENALTY_STATUS', { penalty_id: id, person_id: row.person_id, status }, req.ip);
    res.json({ success: true });
  } catch (e) {
    sendPenaltyError(res, e, 'Status konnte nicht geändert werden');
  }
});

// ==================== MEMBER GROUPS ====================
function parsePositiveId(value: string, label: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new SupportPointInviteError(400, `Ungültige ${label}`);
  }
  return id;
}

function sendSupportPointError(res: any, error: unknown, fallback: string) {
  if (error instanceof SupportPointInviteError) {
    return res.status(error.status).json({ error: error.message });
  }
  const issue = (error as any)?.errors?.[0]?.message;
  if (issue) {
    return res.status(400).json({ error: issue });
  }
  console.error(`[support-points] ${fallback}:`, error);
  return res.status(500).json({ error: fallback });
}

// GET /api/admin/groups — list all groups with member counts
adminRouter.get('/groups', requireFullAdmin, (req, res) => {
  const groups = db.prepare(`
    SELECT g.*, COUNT(pgm.person_id) as member_count
    FROM member_groups g
    LEFT JOIN person_group_memberships pgm ON g.id = pgm.group_id
    GROUP BY g.id
    ORDER BY g.name ASC
  `).all();
  res.json(groups);
});

// POST /api/admin/groups — create group
adminRouter.post('/groups', requireFullAdmin, (req, res) => {
  try {
    const { name, description, color } = supportPointSchema.parse(req.body);
    const stmt = db.prepare('INSERT INTO member_groups (name, description, color) VALUES (?, ?, ?)');
    const info = stmt.run(name, description, color);
    logAudit('admin', req.admin?.id ?? null, 'SUPPORT_POINT_CREATED', {
      support_point_id: info.lastInsertRowid,
      name,
    }, req.ip);
    res.json({ id: info.lastInsertRowid });
  } catch (e: any) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(400).json({ error: 'Name des Stützpunkts bereits vergeben' });
    }
    sendSupportPointError(res, e, 'Ungültige Eingabedaten');
  }
});

// PUT /api/admin/groups/:id — update group
adminRouter.put('/groups/:id', requireFullAdmin, (req, res) => {
  try {
    const supportPointId = parsePositiveId(req.params.id, 'Stützpunkt-ID');
    const { name, description, color } = supportPointSchema.parse(req.body);
    const stmt = db.prepare('UPDATE member_groups SET name = ?, description = ?, color = ? WHERE id = ?');
    const result = stmt.run(name, description, color, supportPointId);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Stützpunkt nicht gefunden' });
    }
    logAudit('admin', req.admin?.id ?? null, 'SUPPORT_POINT_UPDATED', {
      support_point_id: supportPointId,
      name,
    }, req.ip);
    res.json({ success: true });
  } catch (e: any) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(400).json({ error: 'Name des Stützpunkts bereits vergeben' });
    }
    sendSupportPointError(res, e, 'Ungültige Eingabedaten');
  }
});

// DELETE /api/admin/groups/:id — delete group (cascades memberships)
adminRouter.delete('/groups/:id', requireFullAdmin, (req, res) => {
  try {
    const supportPointId = parsePositiveId(req.params.id, 'Stützpunkt-ID');
    const result = db.prepare('DELETE FROM member_groups WHERE id = ?').run(supportPointId);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Stützpunkt nicht gefunden' });
    }
    logAudit('admin', req.admin?.id ?? null, 'SUPPORT_POINT_DELETED', {
      support_point_id: supportPointId,
    }, req.ip);
    res.json({ success: true });
  } catch (e) {
    sendSupportPointError(res, e, 'Stützpunkt konnte nicht gelöscht werden');
  }
});

// GET /api/admin/groups/:id/members — get members of a group
adminRouter.get('/groups/:id/members', requireFullAdmin, (req, res) => {
  try {
    const supportPointId = parsePositiveId(req.params.id, 'Stützpunkt-ID');
    const supportPoint = db.prepare('SELECT 1 FROM member_groups WHERE id = ?').get(supportPointId);
    if (!supportPoint) {
      return res.status(404).json({ error: 'Stützpunkt nicht gefunden' });
    }
    const members = db.prepare(`
      SELECT p.id, p.name, p.username, p.avatar_url, pgm.joined_at
      FROM persons p
      JOIN person_group_memberships pgm ON p.id = pgm.person_id
      WHERE pgm.group_id = ?
      ORDER BY p.name ASC
    `).all(supportPointId);
    res.json(members);
  } catch (e) {
    sendSupportPointError(res, e, 'Mitglieder konnten nicht geladen werden');
  }
});

// POST /api/admin/groups/:id/members — add members to group
adminRouter.post('/groups/:id/members', requireFullAdmin, (req, res) => {
  try {
    const supportPointId = parsePositiveId(req.params.id, 'Stützpunkt-ID');
    const { person_ids } = supportPointMembersSchema.parse(req.body);
    const result = addMembersToSupportPoint(db, supportPointId, person_ids);
    logAudit('admin', req.admin?.id ?? null, 'SUPPORT_POINT_MEMBERS_ADDED', {
      support_point_id: supportPointId,
      person_ids,
      added: result.added,
    }, req.ip);
    res.json(result);
  } catch (e: any) {
    sendSupportPointError(res, e, 'Ungültige Eingabedaten');
  }
});

// DELETE /api/admin/groups/:id/members/:personId — remove member from group
adminRouter.delete('/groups/:id/members/:personId', requireFullAdmin, (req, res) => {
  try {
    const supportPointId = parsePositiveId(req.params.id, 'Stützpunkt-ID');
    const personId = parsePositiveId(req.params.personId, 'Personen-ID');
    const result = removeMemberFromSupportPoint(db, supportPointId, personId);
    logAudit('admin', req.admin?.id ?? null, 'SUPPORT_POINT_MEMBER_REMOVED', {
      support_point_id: supportPointId,
      person_id: personId,
    }, req.ip);
    res.json(result);
  } catch (e) {
    sendSupportPointError(res, e, 'Mitglied konnte nicht entfernt werden');
  }
});

function handleSupportPointInvite(req: any, res: any, supportPointIds: number[], legacyResponse = false) {
  try {
    const eventId = parsePositiveId(req.params.id, 'Event-ID');
    const result = inviteSupportPointsToEvent(db, eventId, supportPointIds);
    logAudit('admin', req.admin?.id ?? null, 'SUPPORT_POINTS_INVITED_TO_EVENT', {
      event_id: eventId,
      support_point_ids: supportPointIds,
      total: result.total,
      invited: result.count,
      skipped: result.skipped,
    }, req.ip);
    return res.json(legacyResponse && result.total === 0
      ? { ...result, message: 'Gruppe hat keine Mitglieder' }
      : result);
  } catch (e) {
    return sendSupportPointError(res, e, 'Stützpunkte konnten nicht eingeladen werden');
  }
}

// POST /api/admin/events/:id/invites/groups — invite multiple support points
adminRouter.post('/events/:id/invites/groups', requireFullAdmin, (req, res) => {
  try {
    const { group_ids } = supportPointInviteSchema.parse(req.body);
    return handleSupportPointInvite(req, res, group_ids);
  } catch (e) {
    return sendSupportPointError(res, e, 'Ungültige Eingabedaten');
  }
});

// Backwards-compatible endpoint for inviting one former "group".
adminRouter.post('/events/:id/invites/group/:groupId', requireFullAdmin, (req, res) => {
  try {
    const supportPointId = parsePositiveId(req.params.groupId, 'Stützpunkt-ID');
    return handleSupportPointInvite(req, res, [supportPointId], true);
  } catch (e) {
    return sendSupportPointError(res, e, 'Ungültige Eingabedaten');
  }
});












// Stats (admin-only)
adminRouter.get('/stats', requireFullAdmin, (req: any, res) => {
  const viewer = viewerForAdmin(db, req.admin.id);
  const visible = visibilityParams(viewer);
  const totalEvents = db.prepare(`SELECT COUNT(*) as count FROM events e WHERE ${visibleEventPredicate('e')}`).get(...visible) as any;
  const totalPersons = db.prepare('SELECT COUNT(*) as count FROM persons WHERE deleted_at IS NULL').get() as any;
  const totalInvites = db.prepare(`SELECT COUNT(*) as count FROM invitees i JOIN events e ON e.id = i.event_id WHERE ${visibleEventPredicate('e')}`).get(...visible) as any;
  
  const eventStats = db.prepare(`
    SELECT 
      e.id, 
      e.title, 
      e.date,
      COUNT(i.id) as total_invites,
      COUNT(CASE WHEN i.status = 'yes' THEN 1 END) as yes_count,
      COUNT(CASE WHEN i.status = 'no' THEN 1 END) as no_count,
      COUNT(CASE WHEN i.status = 'maybe' THEN 1 END) as maybe_count,
      COUNT(CASE WHEN i.status = 'pending' OR (i.id IS NOT NULL AND i.status IS NULL) THEN 1 END) as pending_count
    FROM events e
    LEFT JOIN invitees i ON e.id = i.event_id
    WHERE ${visibleEventPredicate('e')}
    GROUP BY e.id
    ORDER BY e.date DESC
  `).all(...visible) as any[];

  const eventBreakdown = eventStats.map(e => ({
    ...e,
    yes_pct: e.total_invites > 0 ? (e.yes_count / e.total_invites) * 100 : 0,
    no_pct: e.total_invites > 0 ? (e.no_count / e.total_invites) * 100 : 0,
    maybe_pct: e.total_invites > 0 ? (e.maybe_count / e.total_invites) * 100 : 0,
    pending_pct: e.total_invites > 0 ? (e.pending_count / e.total_invites) * 100 : 0
  }));

  const archivedEvents = db.prepare(`SELECT COUNT(*) as count FROM events e WHERE is_archived = 1 AND ${visibleEventPredicate('e')}`).get(...visible) as any;
  const pendingRequests = db.prepare("SELECT COUNT(*) as count FROM registration_requests WHERE status = 'pending'").get() as any;

  // J1: Admin-KPIs — Gesamt-Quote, kommende Fristen, Schwachstellen.
  const invitesTotal = eventBreakdown.reduce((sum, e) => sum + (e.total_invites || 0), 0);
  const yesTotal = eventBreakdown.reduce((sum, e) => sum + (e.yes_count || 0), 0);
  const pendingTotal = eventBreakdown.reduce((sum, e) => sum + (e.pending_count || 0), 0);

  // Kommende Antwortfristen (nächste 7 Tage, nicht archiviert)
  const upcomingDeadlines = db.prepare(`
    SELECT e.id, e.title, e.date, e.response_deadline
    FROM events e
    WHERE e.is_archived = 0 AND e.response_deadline IS NOT NULL
      AND e.response_deadline BETWEEN datetime('now') AND datetime('now', '+7 days')
      AND ${visibleEventPredicate('e')}
    ORDER BY e.response_deadline ASC
  `).all(...visible) as { id: number; title: string; date: string; response_deadline: string }[];

  // Kommende Aktionen mit < 50% Zusagen (Schwachstellen, die Handlung brauchen)
  const lowAttendanceEvents = db.prepare(`
    SELECT e.id, e.title, e.date,
      COUNT(i.id) as total_invites,
      COUNT(CASE WHEN i.status = 'yes' THEN 1 END) as yes_count
    FROM events e
    LEFT JOIN invitees i ON e.id = i.event_id
    WHERE e.is_archived = 0 AND e.date >= datetime('now')
      AND ${visibleEventPredicate('e')}
    GROUP BY e.id
    HAVING COUNT(i.id) > 0 AND (COUNT(CASE WHEN i.status = 'yes' THEN 1 END) * 1.0 / COUNT(i.id)) < 0.5
    ORDER BY e.date ASC
  `).all(...visible) as { id: number; title: string; date: string; total_invites: number; yes_count: number }[];

  res.json({
    events: totalEvents.count,
    archived_events: archivedEvents.count,
    archived_pct: totalEvents.count > 0 ? (archivedEvents.count / totalEvents.count) * 100 : 0,
    persons: totalPersons.count,
    invites: totalInvites.count,
    pending_requests: pendingRequests.count,
    eventBreakdown,
    invites_total: invitesTotal,
    yes_total: yesTotal,
    pending_total: pendingTotal,
    response_rate: invitesTotal > 0 ? Math.round((yesTotal / invitesTotal) * 100) : 0,
    upcoming_deadlines: upcomingDeadlines,
    low_attendance_events: lowAttendanceEvents,
  });
});

// Notifications
adminRouter.get('/notifications', (req, res) => {
  const notifs = db.prepare("SELECT * FROM notifications WHERE user_type = 'admin' ORDER BY created_at DESC LIMIT 50").all();
  res.json(notifs);
});

// Registration Requests (admin-only)
adminRouter.get('/registration-requests', requireFullAdmin, (req, res) => {
  const requests = db.prepare('SELECT * FROM registration_requests ORDER BY created_at DESC').all();
  res.json(requests);
});

// Checklist API
adminRouter.get('/events/:id/checklist', (req: any, res) => {
  const items = db.prepare(`
    SELECT c.*, p.name as claimer_name 
    FROM checklists c 
    LEFT JOIN persons p ON c.claimer_person_id = p.id 
    WHERE c.event_id = ?
    ORDER BY c.created_at ASC
  `).all(req.params.id);
  res.json(items);
});

adminRouter.post('/events/:id/checklist', (req, res) => {
  try {
    const { item_name, notes, quantity } = checklistSchema.parse(req.body);
    const info = db.prepare('INSERT INTO checklists (event_id, item_name, notes, quantity) VALUES (?, ?, ?, ?)').run(req.params.id, item_name, notes ? encrypt(notes) : null, quantity ?? 1);
    logAudit('admin', req.admin.id, 'CHECKLIST_ITEM_CREATED', { event_id: req.params.id, item_id: info.lastInsertRowid, quantity }, req.ip);
    res.json({ id: info.lastInsertRowid });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

adminRouter.delete('/events/:id/checklist/:itemId', (req, res) => {
  db.prepare('DELETE FROM checklists WHERE id = ? AND event_id = ?').run(req.params.itemId, req.params.id);
  logAudit('admin', req.admin.id, 'CHECKLIST_ITEM_DELETED', { event_id: req.params.id, item_id: req.params.itemId }, req.ip);
  res.json({ success: true });
});

// ── Recurrence-Ausnahmen (Serien-Ausnahmen) ────────────────────────────
adminRouter.get('/events/:id/exceptions', (req, res) => {
  const event = db.prepare('SELECT id, recurrence_pattern FROM events WHERE id = ?').get(req.params.id) as { id: number; recurrence_pattern: string | null } | undefined;
  if (!event) return res.status(404).json({ error: 'Termin nicht gefunden' });
  const exceptions = db.prepare(`
    SELECT re.id, re.exception_date, re.kind, re.replacement_event_id, re.note, re.created_at,
           re_ev.title AS replacement_title, re_ev.date AS replacement_date
    FROM recurrence_exceptions re
    LEFT JOIN events re_ev ON re_ev.id = re.replacement_event_id
    WHERE re.event_id = ?
    ORDER BY re.exception_date ASC
  `).all(req.params.id);
  const viewer = req.admin?.id ? viewerForAdmin(db, req.admin.id) : { adminId: null, personId: null };
  res.json({
    isRecurring: !!event.recurrence_pattern,
    exceptions: exceptions.map((ex: any) => {
      const replacementVisible = !!ex.replacement_event_id && eventVisibleTo(db, ex.replacement_event_id, viewer);
      return {
        id: ex.id,
        exceptionDate: ex.exception_date,
        kind: ex.kind,
        replacementEventId: replacementVisible ? ex.replacement_event_id : null,
        replacementTitle: replacementVisible ? ex.replacement_title : null,
        replacementDate: replacementVisible ? ex.replacement_date : null,
        note: ex.note,
        createdAt: ex.created_at,
      };
    }),
  });
});

const recurrenceExceptionSchema = z.object({
  exceptionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum muss yyyy-MM-dd sein'),
  kind: z.enum(['cancelled', 'replaced']),
  note: z.string().max(200).optional().nullable()
    .transform(v => v ? sanitizeText(v.trim()) : v),
  // Für kind='replaced': wenn replacementEventId gesetzt, muss dieser Termin
  // eigenständig (kein recurrence_pattern) sein. Andernfalls wird die
  // Replacement-Aktion ignoriert — wir behalten nur die "cancelled"-Note.
  replacementEventId: z.number().int().positive().optional().nullable(),
});

adminRouter.post('/events/:id/exceptions', (req, res) => {
  try {
    const event = db.prepare('SELECT id, recurrence_pattern FROM events WHERE id = ?').get(req.params.id) as { id: number; recurrence_pattern: string | null } | undefined;
    if (!event) return res.status(404).json({ error: 'Termin nicht gefunden' });
    if (!event.recurrence_pattern) {
      return res.status(400).json({ error: 'Ausnahmen sind nur für Serien-Termine möglich.' });
    }
    const { exceptionDate, kind, note, replacementEventId } = recurrenceExceptionSchema.parse(req.body);

    if (kind === 'replaced') {
      if (!replacementEventId) return res.status(400).json({ error: 'Für „replaced" muss replacementEventId gesetzt sein.' });
      const replacement = db.prepare('SELECT id, recurrence_pattern FROM events WHERE id = ?').get(replacementEventId) as { id: number; recurrence_pattern: string | null } | undefined;
      const viewer = req.admin?.id ? viewerForAdmin(db, req.admin.id) : { adminId: null, personId: null };
      if (!replacement || !eventVisibleTo(db, replacementEventId, viewer)) {
        return res.status(404).json({ error: 'Ersatz-Termin nicht gefunden' });
      }
      if (replacement.recurrence_pattern) return res.status(400).json({ error: 'Ersatz-Termin darf selbst keine Serie sein.' });
    }

    // UNIQUE-Konflikt vorab prüfen — saubere Fehlermeldung statt SqliteError.
    const existing = db.prepare('SELECT id FROM recurrence_exceptions WHERE event_id = ? AND exception_date = ?')
      .get(req.params.id, exceptionDate);
    if (existing) return res.status(409).json({ error: `Es gibt bereits eine Ausnahme für den ${exceptionDate}.` });

    const info = db.prepare(
      'INSERT INTO recurrence_exceptions (event_id, exception_date, kind, replacement_event_id, note) VALUES (?, ?, ?, ?, ?)'
    ).run(req.params.id, exceptionDate, kind, kind === 'replaced' ? replacementEventId ?? null : null, note ?? null);

    logAudit('admin', req.admin.id, 'RECURRENCE_EXCEPTION_CREATED', {
      event_id: req.params.id, exception_date: exceptionDate, kind,
      replacement_event_id: kind === 'replaced' ? replacementEventId : null,
    }, req.ip);
    res.status(201).json({ success: true, id: Number(info.lastInsertRowid) });
  } catch (e: any) {
    if (e?.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Ausnahme existiert bereits für dieses Datum.' });
    const message = e.issues?.[0]?.message ?? e.errors?.[0]?.message ?? e.message ?? 'Ausnahme konnte nicht angelegt werden';
    res.status(400).json({ error: message });
  }
});

adminRouter.delete('/events/:id/exceptions/:exceptionId', (req, res) => {
  try {
    const exceptionId = Number(req.params.exceptionId);
    if (!Number.isFinite(exceptionId) || exceptionId <= 0) return res.status(400).json({ error: 'Ungültige Ausnahme-ID' });
    const result = db.prepare('DELETE FROM recurrence_exceptions WHERE id = ? AND event_id = ?').run(exceptionId, req.params.id);
    if (result.changes === 0) return res.status(404).json({ error: 'Ausnahme nicht gefunden' });
    logAudit('admin', req.admin.id, 'RECURRENCE_EXCEPTION_DELETED', { event_id: req.params.id, exception_id: exceptionId }, req.ip);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.message ?? 'Ausnahme konnte nicht entfernt werden' });
  }
});

// Polls API
adminRouter.get('/events/:id/polls', (req: any, res) => {
  const polls = db.prepare('SELECT * FROM polls WHERE event_id = ?').all(req.params.id) as any[];
  const result = polls.map(poll => {
    const options = db.prepare('SELECT * FROM poll_options WHERE poll_id = ?').all(poll.id) as any[];
    const optionsWithVotes = options.map(opt => {
      const votes = db.prepare('SELECT p.id, p.name FROM poll_responses pr JOIN persons p ON pr.person_id = p.id WHERE pr.option_id = ?').all(opt.id);
      return { ...opt, votes, vote_count: votes.length };
    });
    return { ...poll, options: optionsWithVotes };
  });
  res.json(result);
});

adminRouter.post('/events/:id/polls', (req, res) => {
  try {
    const { question, options } = pollSchema.parse(req.body);

    const pollInfo = db.prepare('INSERT INTO polls (event_id, question) VALUES (?, ?)').run(req.params.id, question);
    const pollId = pollInfo.lastInsertRowid;
    const insertOpt = db.prepare('INSERT INTO poll_options (poll_id, option_text) VALUES (?, ?)');
    for (const opt of options) {
      insertOpt.run(pollId, opt);
    }
    logAudit('admin', req.admin.id, 'POLL_CREATED', { event_id: req.params.id, poll_id: pollId }, req.ip);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

adminRouter.delete('/events/:id/polls/:pollId', (req, res) => {
  db.prepare('DELETE FROM polls WHERE id = ? AND event_id = ?').run(req.params.pollId, req.params.id);
  res.json({ success: true });
});

// Messages API (Admin)
adminRouter.get('/events/:id/messages', (req, res) => {
  const msgs = db.prepare(`
    SELECT m.*, p.name as person_name 
    FROM event_messages m 
    LEFT JOIN persons p ON m.person_id = p.id 
    WHERE m.event_id = ? 
    ORDER BY m.created_at DESC
  `).all(req.params.id);
  res.json(msgs);
});

adminRouter.post('/events/:id/messages', (req, res) => {
  try {
    const { message } = messageSchema.parse(req.body);
    const info = db.prepare('INSERT INTO event_messages (event_id, is_admin, message) VALUES (?, 1, ?)').run(req.params.id, message);
    logAudit('admin', req.admin.id, 'EVENT_MESSAGE_SENT', { event_id: req.params.id, message_id: info.lastInsertRowid }, req.ip);
    res.json({ id: info.lastInsertRowid });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

adminRouter.delete('/events/:id/messages/:msgId', (req, res) => {
  db.prepare('DELETE FROM event_messages WHERE id = ? AND event_id = ?').run(req.params.msgId, req.params.id);
  logAudit('admin', req.admin.id, 'EVENT_MESSAGE_DELETED', { event_id: req.params.id, message_id: req.params.msgId }, req.ip);
  res.json({ success: true });
});

adminRouter.put('/registration-requests/:id/approve', requireFullAdmin, (req, res) => {
  try {
    const code = crypto.randomBytes(32).toString('hex').toUpperCase();
    const request = db.prepare('SELECT * FROM registration_requests WHERE id = ?').get(req.params.id) as any;

    if (!request) {
      return res.status(404).json({ error: 'Anfrage nicht gefunden' });
    }

    // Create person from the approved request
    const requestedUsername = normalizeLoginIdentifier(request.username || request.name.toLowerCase().replace(/\s+/g, '.'));
    if (!isPersonLoginIdentifierAvailable(db, request.name) || !isPersonLoginIdentifierAvailable(db, requestedUsername)) {
      return res.status(409).json({ error: 'Benutzername oder Anzeigename bereits vergeben' });
    }
    const personInfo = db.prepare('INSERT INTO persons (name, username, email) VALUES (?, ?, ?)').run(
      request.name,
      requestedUsername,
      request.email ? encrypt(request.email) : null
    );
    const personId = personInfo.lastInsertRowid;

    db.prepare("UPDATE registration_requests SET status = 'approved', code = ?, person_id = ? WHERE id = ?").run(code, personId, req.params.id);

    logAudit('admin', req.admin.id, 'REGISTRATION_APPROVED', { request_id: req.params.id, name: request.name, person_id: personId }, req.ip);
    res.json({ success: true, code, person_id: personId });
  } catch (e: any) {
    res.status(400).json({ error: 'Fehler beim Genehmigen' });
  }
});

adminRouter.put('/registration-requests/:id/reject', requireFullAdmin, (req, res) => {
  db.prepare("UPDATE registration_requests SET status = 'rejected' WHERE id = ?").run(req.params.id);
  res.json({ success: true });
});

adminRouter.delete('/registration-requests/:id', requireFullAdmin, (req, res) => {
  db.prepare('DELETE FROM registration_requests WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

adminRouter.put('/notifications/:id/read', (req, res) => {
  db.prepare("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_type = 'admin'").run(req.params.id);
  res.json({ success: true });
});

adminRouter.put('/notifications/read-all', (req, res) => {
  db.prepare("UPDATE notifications SET is_read = 1 WHERE user_type = 'admin'").run();
  res.json({ success: true });
});

// Settings
adminRouter.get('/settings', requireFullAdmin, (req: any, res) => {
  const user = db.prepare('SELECT username, avatar_url, totp_secret FROM admin_users WHERE id = ?').get(req.admin.id) as any;
  if (!user) return res.status(404).json({ error: 'Benutzer nicht gefunden' });
  res.json({ username: user.username, avatar_url: user.avatar_url || null, twoFactorEnabled: !!user.totp_secret });
});

// Admin Management
adminRouter.get('/admins', requireFullAdmin, (req, res) => {
  const admins = db.prepare('SELECT id, username FROM admin_users ORDER BY username ASC').all();
  res.json(admins);
});

adminRouter.post('/admins', requireFullAdmin, async (req, res) => {
  try {
    const { username, password } = z.object({
      username: z.string().transform(v => normalizeLoginIdentifier(sanitizeText(v))).pipe(z.string().min(3).max(50)),
      password: strongPassword
    }).parse(req.body);

    if (!isAdminLoginIdentifierAvailable(db, username) || !isPersonLoginIdentifierAvailable(db, username)) {
      return res.status(409).json({ error: 'Benutzername oder Anzeigename bereits vergeben' });
    }

    const hash = await bcrypt.hash(password, 14);
    const info = db.prepare('INSERT INTO admin_users (username, password_hash) VALUES (?, ?)').run(username, hash);
    const adminId = info.lastInsertRowid;

    // Create person for the new admin immediately
    const personInfo = db.prepare('INSERT INTO persons (name, notes) VALUES (?, ?)').run(username, encrypt('Admin Account'));
    const personId = personInfo.lastInsertRowid;
    db.prepare('UPDATE admin_users SET person_id = ? WHERE id = ?').run(personId, adminId);

    logAudit('admin', req.admin.id, 'ADMIN_CREATED', { new_admin_id: adminId, username }, req.ip);
    res.json({ success: true, id: adminId });
  } catch (e: any) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(400).json({ error: 'Benutzername ist bereits vergeben' });
    }
    res.status(400).json({ error: e.errors?.[0]?.message || 'Fehler beim Erstellen des Admins' });
  }
});

adminRouter.delete('/admins/:id', requireFullAdmin, (req, res) => {
  if (Number(req.params.id) === (req as any).admin.id) {
    return res.status(400).json({ error: 'Du kannst dich nicht selbst löschen' });
  }
  db.prepare('DELETE FROM admin_users WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

adminRouter.put('/settings', requireFullAdmin, async (req: any, res) => {
  try {
    const { username, currentPassword, newPassword } = settingsSchema.parse(req.body);

    const user = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(req.admin.id) as any;
    if (!user) return res.status(404).json({ error: 'Benutzer nicht gefunden' });
    if (!isAdminLoginIdentifierAvailable(db, username, req.admin.id) ||
        (user.person_id && !isPersonLoginIdentifierAvailable(db, username, user.person_id))) {
      return res.status(409).json({ error: 'Benutzername oder Anzeigename bereits vergeben' });
    }

    if (newPassword) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Aktuelles Passwort wird benötigt' });
      }
      if (!(await bcrypt.compare(currentPassword, user.password_hash))) {
        return res.status(401).json({ error: 'Aktuelles Passwort ist falsch' });
      }

      // Revoke old tokens when password changes
      if (req.adminToken) {
        try {
          const decoded = jwt.decode(req.adminToken) as { exp: number };
          const expiresAt = new Date(decoded.exp * 1000).toISOString();
          db.prepare('INSERT INTO token_blacklist (token_hash, expires_at) VALUES (?, ?)').run(hashToken(req.adminToken), expiresAt);
        } catch (e) {}
      }

      const newHash = await bcrypt.hash(newPassword, 14);
      db.prepare('UPDATE admin_users SET username = ?, password_hash = ? WHERE id = ?')
        .run(username, newHash, req.admin.id);
      logAudit('admin', req.admin.id, 'PASSWORD_CHANGED', { username }, req.ip);
    } else {
      db.prepare('UPDATE admin_users SET username = ? WHERE id = ?')
        .run(username, req.admin.id);
    }

    // Keep persons table in sync if username changed
    if (username !== user.username && user.person_id) {
      db.prepare('UPDATE persons SET name = ? WHERE id = ?').run(username, user.person_id);
    }

    logAudit('admin', req.admin.id, 'SETTINGS_UPDATED', { username }, req.ip);
    // SECURITY: short-lived admin token (1h) on username change
    const token = jwt.sign({ id: req.admin.id, username: username, v: 1 }, JWT_SECRET, { expiresIn: '1h' });
    res.cookie('vereinsrunde_admin_token', token, {
      httpOnly: true,
      secure: true,
      sameSite: isProd ? 'lax' : 'none',
      path: '/',
      maxAge: 1 * 60 * 60 * 1000,
      priority: 'high'
    });
    res.json({ success: true });
  } catch (e: any) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(400).json({ error: 'Benutzername ist bereits vergeben' });
    }
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

adminRouter.get('/2fa/setup', requireFullAdmin, (req: any, res) => {
  try {
    const secret = generateSecretBase32(20);
    const otpauthUrl = `otpauth://totp/Club-Hub:${encodeURIComponent(req.admin.username)}?secret=${secret}&issuer=Club-Hub`;
    res.json({ secret, otpauthUrl });
  } catch (e) {
    res.status(500).json({ error: 'Fehler beim Generieren der 2FA-Einrichtung' });
  }
});

adminRouter.post('/2fa/enable', requireFullAdmin, (req: any, res) => {
  try {
    const { code, secret } = z.object({
      code: z.string().length(6),
      secret: z.string().min(16).max(64)
    }).parse(req.body);

    if (!verifyTOTP(code, secret)) {
      return res.status(400).json({ error: 'Ungültiger Code. Bitte versuche es erneut.' });
    }

    db.prepare('UPDATE admin_users SET totp_secret = ? WHERE id = ?').run(secret, req.admin.id);
    logAudit('admin', req.admin.id, '2FA_ENABLED', {}, req.ip);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

adminRouter.post('/2fa/disable', requireFullAdmin, (req: any, res) => {
  try {
    db.prepare('UPDATE admin_users SET totp_secret = NULL WHERE id = ?').run(req.admin.id);
    logAudit('admin', req.admin.id, '2FA_DISABLED', {}, req.ip);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Fehler beim Deaktivieren von 2FA' });
  }
});

// GET & POST /api/admin/system-settings
adminRouter.put('/event-types', requireFullAdmin, (req: any, res) => {
  const parsed = eventTypesSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Ungültige Eingabedaten' });
  const config = saveEventTypes(db, parsed.data.types as EventTypeDef[]);
  logAudit('admin', req.admin.id, 'EVENT_TYPES_UPDATED', { active: config.types.filter((t) => t.active).map((t) => t.label) }, req.ip);
  res.json(config);
});

adminRouter.get('/system-settings', requireFullAdmin, (req, res) => {
  const rows = db.prepare('SELECT key, value FROM system_settings').all() as { key: string; value: string }[];
  const settings: Record<string, string> = {};
  for (const r of rows) {
    settings[r.key] = r.value;
  }
  res.json(settings);
});

adminRouter.post('/system-settings', requireFullAdmin, (req: any, res) => {
  try {
    const data = req.body;
    const stmt = db.prepare(`
      INSERT INTO system_settings (key, value)
      VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `);
    
    for (const [key, val] of Object.entries(data)) {
      if (typeof key === 'string' && (typeof val === 'string' || typeof val === 'number')) {
        stmt.run(key, String(val));
      }
    }
    logAudit('admin', req.admin.id, 'SYSTEM_SETTINGS_UPDATED', data, req.ip);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.message || 'Fehler beim Speichern der Systemeinstellungen' });
  }
});

// GET /api/admin/backups
adminRouter.get('/backups', requireFullAdmin, (req, res) => {
  try {
    const backups = listDatabaseBackups();
    res.json(backups);
  } catch (e: any) {
    res.status(500).json({ error: 'Backups konnten nicht geladen werden' });
  }
});

// POST /api/admin/backups
adminRouter.post('/backups', requireFullAdmin, async (req: any, res) => {
  try {
    const result = await createDatabaseBackup();
    logAudit('admin', req.admin.id, 'DATABASE_BACKUP_CREATED', { filename: result.filename }, req.ip);
    res.json({ success: true, backup: result });
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Fehler beim Erstellen des Backups' });
  }
});
