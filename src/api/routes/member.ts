import { Router } from 'express';
import { db, encrypt, decrypt } from '../../db/index.ts';
import bcrypt from '../bcryptCompat.ts';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { JWT_SECRET, isProd, logAudit, requireAuth, requirePersonAuth, awardXP, calculateAchievementsForPerson, calculateAchievementProgress, calculateRankForAchievements, hashToken, revokeRequestTokens, encrypt as helperEncrypt, decrypt as helperDecrypt, apiRouter, registrationRequestLimiter, loginLimiter, geocodeLocation, issuePersonSession, resolveAuthTokens } from '../helpers.ts';
import { adminRouter } from './admin.ts';
import { findPersonForLogin, isPersonLoginIdentifierAvailable } from '../../lib/loginLookup.ts';
import { buildLoginRateLimitKey, normalizeLoginIdentifier } from '../../lib/authIdentifiers.ts';
import { LOGIN_REWARD_COINS, LOGIN_REWARD_XP, CHECKIN_REWARD_COINS, CHECKIN_REWARD_XP } from '../../lib/coinRewards.ts';
import { sendNotificationToAll, sendNotificationToPerson, pushToLinkedAdmins } from './push.ts';
import { shopItemIdSchema, sanitizeText, strongPassword, registrationRequestSchema, registerWithCodeSchema, loginSchema, respondSchema, datePollVoteSchema, messageSchema, boardPostSchema, BOARD_CATEGORIES } from '../schemas.ts';
import { detectImageMagic, readBodyAsBuffer } from '../uploads.ts';
import { deletePersonAccount, AccountDeletionError } from '../../services/accountDeletion.ts';
import { listPenaltyCatalog } from '../../services/penaltyCatalogService.ts';
import { listOwnPenalties } from '../../services/penaltyService.ts';
import { getShopEffectValue, type ShopItem, type ShopItemType } from '../../lib/shopCatalog.ts';
import { buildCalendarIcs } from '../../lib/ical.ts';
import { expandRecurringDates, isRecurrencePattern } from '../../lib/recurrence.ts';
import { isEventCreator, viewerForPerson, visibilityParams, visibleEventPredicate, eventVisibleTo } from '../eventVisibility.ts';

const genericLoginError = 'Ungültige Anmeldedaten oder Account gesperrt.';
const dummyPasswordHash = '$2b$10$nkb9SQMHLeA/foGAs9YTFOjejDYBjPi9bCny5WJSPrnvK.1z.Kzu2';

export const publicRouter = Router();

/**
 * Passwort-Hash, mit dem „Konto löschen“ bestätigt wird: das eigene
 * Mitglieds-Passwort, sonst (Admin ohne eigenes Mitglieds-Passwort) das
 * Admin-Passwort. Reine Google-Konten haben keins → null.
 */
function getDeletionPasswordHash(req: any): string | null {
  const own = db.prepare('SELECT password_hash FROM persons WHERE id = ?').get(req.person.id) as { password_hash: string | null } | undefined;
  if (own?.password_hash) return own.password_hash;
  const admin = db.prepare('SELECT password_hash FROM admin_users WHERE person_id = ? AND password_hash IS NOT NULL LIMIT 1').get(req.person.id) as { password_hash: string } | undefined;
  return admin?.password_hash ?? null;
}

/**
 * Coin-Gutschrift/-Abzug im Verlauf festhalten (coin_transactions).
 * Vorher wurden nur Ausgaben gebucht – Bonus und Check-in fehlten, der
 * Verlauf im Shop war dadurch unvollständig.
 */
function bookCoins(personId: number, amount: number, kind: 'earn_login' | 'earn_checkin', note: string) {
  try {
    const row = db.prepare('SELECT jaeger_coins FROM persons WHERE id = ?').get(personId) as { jaeger_coins: number } | undefined;
    db.prepare('INSERT INTO coin_transactions (person_id, amount, kind, balance_after, note) VALUES (?, ?, ?, ?, ?)')
      .run(personId, amount, kind, row?.jaeger_coins ?? 0, note);
  } catch (e) {
    console.warn('[coins] Buchung fehlgeschlagen:', e);
  }
}

publicRouter.get('/members', requirePersonAuth, (req: any, res) => {
  try {
    const members = db.prepare(`
      SELECT id, name, username, avatar_url, equipped_title, xp, skill_level, bio, interests
      FROM persons
      WHERE password_hash IS NOT NULL
      ORDER BY name ASC
    `).all() as any[];

    const sanitized = members.map(m => {
      const xp = m.xp || 0;
      const level = Math.floor(xp / 100) + 1;
      return {
        id: m.id,
        name: m.name,
        username: m.username,
        avatar_url: m.avatar_url,
        equipped_title: m.equipped_title,
        skill_level: m.skill_level,
        bio: m.bio,
        interests: m.interests,
        xp,
        level
      };
    });

    res.json(sanitized);
  } catch (e) {
    res.status(500).json({ error: 'Mitgliederliste konnte nicht geladen werden' });
  }
});

// Muss vor /events/:id stehen – sonst fängt :id = "suggestions" die Anfrage ab.
publicRouter.get('/events/suggestions', requirePersonAuth, (req: any, res) => {
  try {
    const personId = req.person.id;
    const suggestions = db.prepare(`
      SELECT *
      FROM event_suggestions
      WHERE creator_person_id = ?
      ORDER BY created_at DESC
    `).all(personId);
    res.json(suggestions);
  } catch (e) {
    res.status(500).json({ error: 'Fehler beim Laden deiner Vorschläge.' });
  }
});

publicRouter.get('/events/:id', requirePersonAuth, (req: any, res) => {
  try {
    const eventId = parseInt(req.params.id, 10);
    if (!Number.isFinite(eventId)) return res.status(400).json({ error: 'Ungültige ID' });
    const personId = req.person.id;

    const inviteeQuery = `
      SELECT i.*, p.password_hash as has_profile, p.username as suggested_username,
        (SELECT 1 FROM admin_users a WHERE a.person_id = i.person_id) as is_admin_account
      FROM invitees i 
      JOIN persons p ON i.person_id = p.id
      WHERE i.event_id = ? AND i.person_id = ?
    `;
    let invitee = db.prepare(inviteeQuery).get(eventId, personId) as any;

    if (!invitee) {
      const viewer = viewerForPerson(db, personId);
      if (!isEventCreator(db, eventId, viewer)) {
        return res.status(403).json({ error: 'Keine Einladung für dieses Event' });
      }
      const person = db.prepare('SELECT name FROM persons WHERE id = ?').get(personId) as { name: string } | undefined;
      if (!person) return res.status(403).json({ error: 'Keine Einladung für dieses Event' });
      db.prepare(`INSERT OR IGNORE INTO invitees (event_id, person_id, name_snapshot, token, status) VALUES (?, ?, ?, ?, 'pending')`)
        .run(eventId, personId, person.name, crypto.randomBytes(32).toString('hex'));
      invitee = db.prepare(inviteeQuery).get(eventId, personId);
      if (!invitee) return res.status(403).json({ error: 'Keine Einladung für dieses Event' });
    }

    const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as any;
    if (!event) return res.status(404).json({ error: 'Event nicht gefunden' });

    const participants = db.prepare(`
      SELECT p.name, i.status, i.guests_count, i.person_id
      FROM invitees i
      JOIN persons p ON i.person_id = p.id
      WHERE i.event_id = ? AND i.person_id != ? AND i.status IS NOT NULL AND i.status != 'pending'
      ORDER BY 
        CASE i.status 
          WHEN 'yes' THEN 1 
          WHEN 'maybe' THEN 2 
          WHEN 'no' THEN 3 
          ELSE 4 
        END,
        p.name ASC
    `).all(event.id, personId);

    const checklist = db.prepare(`
      SELECT c.*, p.name as claimer_name 
      FROM checklists c 
      LEFT JOIN persons p ON c.claimer_person_id = p.id 
      WHERE c.event_id = ?
      ORDER BY c.created_at ASC
    `).all(event.id);

    const pollsData = db.prepare('SELECT * FROM polls WHERE event_id = ?').all(event.id) as any[];
    const polls = pollsData.map(poll => {
      const options = db.prepare('SELECT * FROM poll_options WHERE poll_id = ?').all(poll.id) as any[];
      const optionsWithVotes = options.map(opt => {
        const votes = db.prepare('SELECT p.id, p.name FROM poll_responses pr JOIN persons p ON pr.person_id = p.id WHERE pr.option_id = ?').all(opt.id);
        return { ...opt, votes, vote_count: votes.length };
      });
      return { ...poll, options: optionsWithVotes };
    });

    const messages = db.prepare(`
      SELECT m.*, p.name as person_name 
      FROM event_messages m 
      LEFT JOIN persons p ON m.person_id = p.id 
      WHERE m.event_id = ? 
      ORDER BY m.created_at DESC
    `).all(event.id);

    res.json({ 
      invitee: { ...invitee, has_profile: !!invitee.has_profile || !!invitee.is_admin_account, is_admin_account: !!invitee.is_admin_account }, 
      aktion: event,
      participants,
      checklist,
      polls,
      messages
    });
  } catch (e) {
    res.status(500).json({ error: 'Event-Details konnten nicht geladen werden' });
  }
});

const rateEventSchema = z.object({
  stars: z.number().min(1).max(5),
  comment: z.string().max(1000).transform(sanitizeText).optional().nullable()
});

publicRouter.post('/events/:id/rate', requirePersonAuth, (req: any, res) => {
  try {
    const eventId = parseInt(req.params.id, 10);
    if (!Number.isFinite(eventId)) return res.status(400).json({ error: 'Ungültige ID' });
    const personId = req.person.id;

    const { stars, comment } = rateEventSchema.parse(req.body);

    const event = db.prepare('SELECT date FROM events WHERE id = ?').get(eventId) as any;
    if (!event) return res.status(404).json({ error: 'Event nicht gefunden' });

    if (new Date(event.date) > new Date()) {
      return res.status(400).json({ error: 'Dieses Event hat noch nicht stattgefunden' });
    }

    const invitee = db.prepare('SELECT checked_in FROM invitees WHERE event_id = ? AND person_id = ?').get(eventId, personId) as any;
    if (!invitee || invitee.checked_in !== 1) {
      return res.status(400).json({ error: 'Du kannst nur Events bewerten, an denen du teilgenommen hast' });
    }

    db.prepare(`
      INSERT INTO event_ratings (event_id, person_id, stars, comment)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(event_id, person_id) DO UPDATE SET stars = excluded.stars, comment = excluded.comment
    `).run(eventId, personId, stars, comment || null);

    awardXP(personId, 10);

    res.json({ success: true });
  } catch (e: any) {
    if (e.errors) {
      return res.status(400).json({ error: e.errors[0]?.message || 'Ungültige Daten' });
    }
    res.status(500).json({ error: 'Bewertung konnte nicht gespeichert werden' });
  }
});

publicRouter.get('/leaderboard', requirePersonAuth, (req: any, res) => {
  try {
    const topMembers = db.prepare(`
      SELECT id, name, username, avatar_url, equipped_title, xp
      FROM persons
      WHERE deleted_at IS NULL
      ORDER BY COALESCE(xp, 0) DESC, name ASC
      LIMIT 20
    `).all() as any[];

    const result = topMembers.map((m, index) => {
      const xp = m.xp || 0;
      const level = Math.floor(xp / 100) + 1;
      return {
        id: m.id,
        name: m.name,
        username: m.username,
        avatar_url: m.avatar_url,
        equipped_title: m.equipped_title,
        xp,
        level,
        rank: index + 1
      };
    });

    res.json(result);
  } catch (e) {
    res.status(500).json({ error: 'Leaderboard konnte nicht geladen werden' });
  }
});

publicRouter.get('/achievements/new', requirePersonAuth, (req: any, res) => {
  try {
    const personId = req.person.id;
    const achievements = calculateAchievementsForPerson(personId);
    
    const seen = db.prepare('SELECT achievement_id FROM person_achievements_seen WHERE person_id = ?').all(personId) as { achievement_id: string }[];
    const seenIds = seen.map(s => s.achievement_id);

    const newAchievements = achievements.filter(a => !seenIds.includes(a.id));

    res.json(newAchievements);
  } catch (e) {
    res.status(500).json({ error: 'Neue Achievements konnten nicht geladen werden' });
  }
});

const seenAchievementSchema = z.object({
  achievementId: z.string().min(1)
});

publicRouter.post('/achievements/seen', requirePersonAuth, (req: any, res) => {
  try {
    const personId = req.person.id;
    const { achievementId } = seenAchievementSchema.parse(req.body);

    db.prepare(`
      INSERT OR IGNORE INTO person_achievements_seen (person_id, achievement_id)
      VALUES (?, ?)
    `).run(personId, achievementId);

    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: 'Achievement konnte nicht als gesehen markiert werden' });
  }
});

// GET /api/public/profile/:id — read-only view of another member's profile
publicRouter.get('/profile/:id', requirePersonAuth, (req: any, res) => {
  const targetId = parseInt(req.params.id, 10);
  if (!Number.isFinite(targetId)) return res.status(400).json({ error: 'Ungültige ID' });

  const user = db.prepare(
    'SELECT id, username, name, avatar_url, created_at, jaeger_coins, equipped_title, equipped_calling_card, equipped_theme, xp FROM persons WHERE id = ? AND deleted_at IS NULL'
  ).get(targetId) as any;
  if (!user) return res.status(404).json({ error: 'Mitglied nicht gefunden' });

  const achievements = calculateAchievementsForPerson(targetId);
  const achievementProgress = calculateAchievementProgress(targetId);
  const rank = calculateRankForAchievements(achievements.length);

  // Attended events breakdown
  const attended = db.prepare(`
    SELECT e.type, COUNT(*) as count
    FROM invitees i
    JOIN events e ON e.id = i.event_id
    WHERE i.person_id = ? AND i.status IN ('yes', 'attended')
    GROUP BY e.type
  `).all(targetId) as { type: string; count: number }[];
  const attendedByType: Record<string, number> = {};
  let attendedCount = 0;
  for (const row of attended) {
    attendedByType[row.type] = row.count;
    attendedCount += row.count;
  }

  res.json({
    id: user.id,
    username: user.username,
    name: user.name,
    avatar_url: user.avatar_url,
    created_at: user.created_at,
    jaeger_coins: user.jaeger_coins || 0,
    equipped_title: user.equipped_title,
    equipped_calling_card: user.equipped_calling_card,
    equipped_theme: user.equipped_theme,
    xp: user.xp || 0,
    achievements,
    achievementProgress,
    rank,
    attended_count: attendedCount,
    attended_by_type: attendedByType,
  });
});

// DELETE /api/public/profile — eigenes Konto vollständig löschen.
// Bestätigung: Passwort (falls vorhanden) + Text „LÖSCHEN“. Persönliche Daten
// werden gelöscht, Beiträge für andere bleiben als „Ehemaliges Mitglied“.
publicRouter.delete('/profile', requirePersonAuth, async (req: any, res) => {
  try {
    const { password, confirm } = z.object({
      password: z.string().max(200).optional(),
      confirm: z.string().max(20),
    }).parse(req.body ?? {});
    if (confirm.trim().toUpperCase() !== 'LÖSCHEN') {
      return res.status(400).json({ error: 'Bitte zur Bestätigung LÖSCHEN eintippen.' });
    }
    const hash = getDeletionPasswordHash(req);
    if (hash && !(password && await bcrypt.compare(password, hash))) {
      return res.status(401).json({ error: 'Passwort ist falsch.' });
    }
    const personId = req.person.id as number;
    const result = deletePersonAccount(db, personId);
    logAudit('person', personId, 'ACCOUNT_DELETED', { cancelled_orders: result.cancelledOrders, admin_removed: result.removedAdminAccount }, req.ip);
    revokeRequestTokens(req);
    const cookieOpts = { httpOnly: true, secure: isProd, sameSite: 'lax' as const, path: '/' };
    res.clearCookie('vereinsrunde_person_token', cookieOpts);
    res.clearCookie('vereinsrunde_admin_token', cookieOpts);
    res.json({ success: true, ...result });
  } catch (e: any) {
    if (e instanceof AccountDeletionError) return res.status(e.status).json({ error: e.message });
    if (e?.errors) return res.status(400).json({ error: 'Ungültige Eingabe' });
    console.error('[account-deletion]', e);
    res.status(500).json({ error: 'Konto konnte nicht gelöscht werden.' });
  }
});

publicRouter.get('/profile', requirePersonAuth, (req: any, res) => {
  const user = db.prepare('SELECT username, name, avatar_url, email, created_at, jaeger_coins, last_login_reward_date, equipped_title, equipped_calling_card, equipped_theme, xp, sync_token, skill_level, bio, interests FROM persons WHERE id = ?').get(req.person.id) as any;
  if (!user) return res.status(404).json({ error: 'Benutzer nicht gefunden' });
  
  const achievements = calculateAchievementsForPerson(req.person.id);
  const achievementProgress = calculateAchievementProgress(req.person.id);
  const rank = calculateRankForAchievements(achievements.length);

  // Daily login reward (+20 JägerCoins, +10 XP)
  const todayStr = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
  let dailyCoinsAwarded = false;
  let currentCoins = user.jaeger_coins || 0;
  let currentXp = user.xp || 0;

  if (user.last_login_reward_date !== todayStr) {
    db.prepare('UPDATE persons SET jaeger_coins = jaeger_coins + ?, last_login_reward_date = ? WHERE id = ?').run(LOGIN_REWARD_COINS, todayStr, req.person.id);
    bookCoins(req.person.id, LOGIN_REWARD_COINS, 'earn_login', 'Täglicher Bonus');
    awardXP(req.person.id, LOGIN_REWARD_XP);
    dailyCoinsAwarded = true;
    currentCoins += LOGIN_REWARD_COINS;
    currentXp += LOGIN_REWARD_XP;
  }

  // Handle iCal Sync Token auto-generation
  let syncToken = user.sync_token;
  if (!syncToken) {
    syncToken = crypto.randomBytes(16).toString('hex');
    db.prepare('UPDATE persons SET sync_token = ? WHERE id = ?').run(syncToken, req.person.id);
  }

  res.json({ 
    username: user.username, 
    name: user.name, 
    avatar_url: user.avatar_url, 
    email: user.email, 
    created_at: user.created_at,
    jaeger_coins: currentCoins,
    equipped_title: user.equipped_title,
    equipped_calling_card: user.equipped_calling_card,
    equipped_theme: user.equipped_theme,
    xp: currentXp,
    sync_token: syncToken,
    skill_level: user.skill_level,
    bio: user.bio,
    interests: user.interests,
    achievements,
    achievementProgress,
    rank,
    dailyCoinsAwarded,
    // Für „Konto löschen“: muss zur Bestätigung ein Passwort eingegeben werden?
    has_password: !!getDeletionPasswordHash(req),
  });
});

// GET /api/public/penalty-catalog — Strafenkatalog (nur aktive Einträge, lesend für alle Mitglieder)
publicRouter.get('/penalty-catalog', requirePersonAuth, (_req, res) => {
  res.json(listPenaltyCatalog(db, { includeInactive: false }));
});

// GET /api/public/my-penalties — eigene Strafen (offen + erledigt, keine aufgehobenen)
publicRouter.get('/my-penalties', requirePersonAuth, (req: any, res) => {
  if (!req.person?.id) return res.json([]);
  res.json(listOwnPenalties(db, req.person.id, decrypt));
});
// ── Nicht-stören (DND) ──
// "Bis morgen 8:00 stummschalten": setzt dnd_until. Normale Push-Benachrichtigungen
// werden zentral in sendNotificationToPerson unterdrückt (Strafen ausgenommen).
const dndSchema = z.object({
  dnd_until: z.string().max(40).nullable().optional(),
});

publicRouter.get('/dnd', requirePersonAuth, (req: any, res) => {
  const person = db.prepare('SELECT dnd_until FROM persons WHERE id = ?').get(req.person.id) as any;
  const dndUntil = person?.dnd_until || null;
  const active = !!dndUntil && new Date(dndUntil).getTime() > Date.now();
  res.json({ dnd_until: dndUntil, active });
});

publicRouter.put('/dnd', requirePersonAuth, (req: any, res) => {
  try {
    const parsed = dndSchema.parse(req.body);
    if (parsed.dnd_until === undefined || parsed.dnd_until === null) {
      db.prepare('UPDATE persons SET dnd_until = NULL WHERE id = ?').run(req.person.id);
    } else {
      const ts = new Date(parsed.dnd_until).getTime();
      if (Number.isNaN(ts)) return res.status(400).json({ error: 'Ungültiger Zeitpunkt' });
      db.prepare('UPDATE persons SET dnd_until = ? WHERE id = ?').run(new Date(ts).toISOString(), req.person.id);
    }
    const person = db.prepare('SELECT dnd_until FROM persons WHERE id = ?').get(req.person.id) as any;
    const dndUntil = person?.dnd_until || null;
    const active = !!dndUntil && new Date(dndUntil).getTime() > Date.now();
    res.json({ dnd_until: dndUntil, active });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Ungültige Anfrage' });
  }
});

// ── Push-Präferenzen ──
// Feingranulare Steuerung, welche Kategorien als Web-Push ankommen.
const PUSH_PREF_KEYS = ['reminders', 'digest', 'invitations', 'board'] as const;

function getPushPrefs(personId: number): Record<typeof PUSH_PREF_KEYS[number], boolean> {
  const defaults = { reminders: true, digest: true, invitations: true, board: true };
  const row = db.prepare('SELECT push_prefs FROM persons WHERE id = ?').get(personId) as any;
  if (!row?.push_prefs) return { ...defaults };
  try {
    const parsed = JSON.parse(row.push_prefs) as Record<string, unknown>;
    return {
      reminders: parsed.reminders !== false,
      digest: parsed.digest !== false,
      invitations: parsed.invitations !== false,
      board: parsed.board !== false,
    };
  } catch {
    return { ...defaults };
  }
}

const pushPrefsSchema = z.object({
  reminders: z.boolean().optional(),
  digest: z.boolean().optional(),
  invitations: z.boolean().optional(),
  board: z.boolean().optional(),
});

publicRouter.get('/push-prefs', requirePersonAuth, (req: any, res) => {
  res.json(getPushPrefs(req.person.id));
});

publicRouter.put('/push-prefs', requirePersonAuth, (req: any, res) => {
  try {
    const parsed = pushPrefsSchema.parse(req.body);
    const prefs = getPushPrefs(req.person.id);
    for (const key of PUSH_PREF_KEYS) {
      if (typeof parsed[key] === 'boolean') prefs[key] = parsed[key];
    }
    db.prepare('UPDATE persons SET push_prefs = ? WHERE id = ?').run(JSON.stringify(prefs), req.person.id);
    res.json(getPushPrefs(req.person.id));
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'Ungültige Anfrage' });
  }
});

// ── Globale Suche ──
// Durchsucht Aktionen, Personen und Pinnwand-Beiträge (LIKE, case-insensitiv).
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (m) => `\\${m}`);
}

publicRouter.get('/search', requirePersonAuth, (req: any, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ events: [], persons: [], posts: [] });
  if (q.length > 50) return res.status(400).json({ error: 'Suchbegriff zu lang' });

  const like = `%${escapeLike(q)}%`;

  const viewer = viewerForPerson(db, req.person.id);
  const events = db.prepare(`
    SELECT e.id, e.title, e.date, e.type, e.location
    FROM events e
    WHERE e.is_archived = 0 AND (e.title LIKE ? ESCAPE '\\' OR e.location LIKE ? ESCAPE '\\')
      AND ${visibleEventPredicate('e')}
    ORDER BY e.date ASC
    LIMIT 8
  `).all(like, like, ...visibilityParams(viewer)) as any[];

  const persons = db.prepare(`
    SELECT id, name, username, avatar_url
    FROM persons
    WHERE password_hash IS NOT NULL AND (name LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\')
    ORDER BY name ASC
    LIMIT 8
  `).all(like, like) as any[];

  const posts = db.prepare(`
    SELECT id, title, content, type, category, author_name, created_at
    FROM board_posts
    WHERE title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\'
    ORDER BY created_at DESC
    LIMIT 8
  `).all(like, like) as any[];

  res.json({
    events: events.map((e: any) => ({ id: e.id, title: e.title, date: e.date, type: e.type, location: e.location })),
    persons: persons.map((p: any) => ({ id: p.id, name: p.name, username: p.username, avatar_url: p.avatar_url })),
    posts: posts.map((p: any) => ({
      id: p.id,
      title: p.title,
      type: p.type,
      category: p.category,
      snippet: (p.content || '').slice(0, 120),
      author_name: p.author_name,
      created_at: p.created_at,
    })),
  });
});

const memberProfileSchema = z.object({
  name: z.string().min(1, 'Name ist erforderlich').max(100).transform(sanitizeText).optional(),
  username: z.string().transform(v => normalizeLoginIdentifier(sanitizeText(v))).pipe(z.string().min(3, 'Benutzername muss mindestens 3 Zeichen lang sein').max(50)).optional(),
  email: z.string().email('Ungültige E-Mail-Adresse').max(255).optional().nullable().or(z.literal('')),
  avatar_url: z.union([
    z.string().url(),
    z.string().regex(/^data:image\/(jpeg|png|gif|webp);base64,/, 'Ungültiges Bildformat').max(500_000, 'Bild ist zu groß')
  ]).optional().nullable(),
  currentPassword: z.string().max(100).optional(),
  newPassword: strongPassword.optional(),
  confirmPassword: z.string().optional(),
  skill_level: z.string().max(50).optional().nullable(),
  bio: z.string().max(1000).optional().nullable(),
  interests: z.string().max(255).optional().nullable()
}).refine(data => !data.newPassword || data.newPassword === data.confirmPassword, {
  message: 'Passwörter stimmen nicht überein',
  path: ['confirmPassword']
});

publicRouter.put('/profile', requirePersonAuth, async (req: any, res) => {
  try {
    const parsed = memberProfileSchema.parse(req.body);
    const { currentPassword, newPassword } = parsed;

    const user = db.prepare('SELECT * FROM persons WHERE id = ?').get(req.person.id) as any;
    if (!user) return res.status(404).json({ error: 'Benutzer nicht gefunden' });

    // Nicht gesendete Felder bleiben unverändert. Früher wurden sie auf NULL
    // gesetzt: Profilbild ändern oder Passwort ändern löschte Bio, Können,
    // Interessen und die E-Mail.
    const sent = (key: string) => Object.prototype.hasOwnProperty.call(req.body ?? {}, key);
    const name = sent('name') && parsed.name ? parsed.name : user.name;
    const username = sent('username') && parsed.username ? parsed.username : user.username;
    const emailValue = sent('email') ? (parsed.email ? encrypt(parsed.email) : null) : user.email ?? null;
    const avatar_url = sent('avatar_url') ? parsed.avatar_url ?? null : user.avatar_url ?? null;
    const skill_level = sent('skill_level') ? parsed.skill_level ?? null : user.skill_level ?? null;
    const bio = sent('bio') ? parsed.bio ?? null : user.bio ?? null;
    const interests = sent('interests') ? parsed.interests ?? null : user.interests ?? null;
    if (!isPersonLoginIdentifierAvailable(db, name, req.person.id) ||
        !isPersonLoginIdentifierAvailable(db, username, req.person.id)) {
      return res.status(409).json({ error: 'Benutzername oder Anzeigename bereits vergeben' });
    }

    if (newPassword) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Aktuelles Passwort wird benötigt' });
      }
      if (!user.password_hash || !(await bcrypt.compare(currentPassword, user.password_hash))) {
        return res.status(401).json({ error: 'Aktuelles Passwort ist falsch' });
      }

      if (req.personToken) {
        try {
          const decoded = jwt.decode(req.personToken) as { exp: number };
          const expiresAt = new Date(decoded.exp * 1000).toISOString();
          db.prepare('INSERT INTO token_blacklist (token_hash, expires_at) VALUES (?, ?)').run(hashToken(req.personToken), expiresAt);
        } catch (e) {}
      }

      const newHash = await bcrypt.hash(newPassword, 12);
      db.prepare('UPDATE persons SET username = ?, name = ?, email = ?, avatar_url = ?, password_hash = ?, skill_level = ?, bio = ?, interests = ? WHERE id = ?')
        .run(username, name, emailValue, avatar_url, newHash, skill_level, bio, interests, req.person.id);
      logAudit('person', req.person.id, 'PASSWORD_CHANGED', { username }, req.ip);
    } else {
      db.prepare('UPDATE persons SET username = ?, name = ?, email = ?, avatar_url = ?, skill_level = ?, bio = ?, interests = ? WHERE id = ?')
        .run(username, name, emailValue, avatar_url, skill_level, bio, interests, req.person.id);
    }

    logAudit('person', req.person.id, 'PROFILE_UPDATED', { username }, req.ip);
    res.json({ success: true });
  } catch (e: any) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(400).json({ error: 'Benutzername bereits vergeben' });
    }
    if (e.errors) {
      return res.status(400).json({ error: e.errors[0]?.message || 'Ungültige Daten' });
    }
    res.status(400).json({ error: 'Ungültige Daten' });
  }
});

type ShopItemRow = {
  id: string;
  type: ShopItemType;
  name: string;
  description: string;
  cost: number;
  level_required: number;
  template_key: string;
  sort_order: number;
  is_active: number;
  admin_only: number;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  resale_value_percent: number;
  is_tradeable: number;
  is_giftable: number;
};

function mapShopItem(row: ShopItemRow): ShopItem {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    description: row.description,
    cost: row.cost,
    levelRequired: row.level_required,
    templateKey: row.template_key,
    sortOrder: row.sort_order,
    isActive: row.is_active === 1,
    adminOnly: row.admin_only === 1,
    rarity: row.rarity,
    resaleValuePercent: row.resale_value_percent,
    isTradeable: row.is_tradeable === 1,
    isGiftable: row.is_giftable === 1,
  };
}

function findShopItem(itemId: string): ShopItem | null {
  const row = db.prepare('SELECT * FROM shop_items WHERE id = ?').get(itemId) as ShopItemRow | undefined;
  return row ? mapShopItem(row) : null;
}

// GET /api/public/shop/owned — besessene Darstellungs-Items (Theme, Titel,
// Profilbanner) und was davon ausgerüstet ist. Der virtuelle Shop ist
// entfernt; Gekauftes bleibt nutzbar und lässt sich im Profil wechseln.
publicRouter.get('/shop/owned', requirePersonAuth, (req: any, res) => {
  const personId = req.person.id;
  const rows = db.prepare(`
    SELECT DISTINCT si.* FROM person_purchases pp
    JOIN shop_items si ON si.id = pp.item_id
    WHERE pp.person_id = ? AND si.type IN ('title', 'calling_card', 'theme')
    ORDER BY si.type, si.sort_order, si.name
  `).all(personId) as ShopItemRow[];
  const eq = db.prepare(`
    SELECT equipped_title_item_id, equipped_calling_card_item_id, equipped_theme_item_id FROM persons WHERE id = ?
  `).get(personId) as { equipped_title_item_id: string | null; equipped_calling_card_item_id: string | null; equipped_theme_item_id: string | null } | undefined;
  res.json({
    items: rows.map(mapShopItem).map((i) => ({ id: i.id, type: i.type, name: i.name, rarity: i.rarity })),
    equipped: {
      title: eq?.equipped_title_item_id ?? null,
      calling_card: eq?.equipped_calling_card_item_id ?? null,
      theme: eq?.equipped_theme_item_id ?? null,
    },
  });
});

// GET /api/public/shop/transactions?range=7d|30d|all&limit=200
// Coin-Historie für die neue "Wofür habe ich wie viel ausgegeben?" UI.
publicRouter.get('/shop/transactions', requirePersonAuth, (req: any, res) => {
  try {
    const personId = req.person.id;
    const range = String(req.query.range ?? '30d');
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? '100'), 10) || 100, 1), 200);
    const sinceDays = range === '7d' ? 7 : range === '30d' ? 30 : null;

    const rows = db.prepare(`
      SELECT ct.id, ct.amount, ct.kind, ct.ref_item_id, ct.ref_person_id,
             ct.balance_after, ct.note, ct.created_at,
             si.name AS ref_item_name,
             p.name  AS ref_person_name
      FROM coin_transactions ct
      LEFT JOIN shop_items si ON si.id = ct.ref_item_id
      LEFT JOIN persons  p   ON p.id  = ct.ref_person_id
      WHERE ct.person_id = ?
        ${sinceDays !== null ? `AND ct.created_at >= datetime('now', '-${sinceDays} days')` : ''}
      ORDER BY ct.created_at DESC, ct.id DESC
      LIMIT ${limit}
    `).all(personId) as Array<{
      id: number; amount: number; kind: string; ref_item_id: string | null; ref_person_id: number | null;
      balance_after: number; note: string | null; created_at: string;
      ref_item_name: string | null; ref_person_name: string | null;
    }>;
    res.json({
      transactions: rows.map(r => ({
        id: r.id,
        amount: r.amount,
        kind: r.kind,
        refItemId: r.ref_item_id,
        refPersonId: r.ref_person_id,
        refItemName: r.ref_item_name,
        refPersonName: r.ref_person_name,
        balanceAfter: r.balance_after,
        note: r.note,
        createdAt: r.created_at,
      })),
      range,
      count: rows.length,
    });
  } catch (e: any) {
    console.error('[shop/transactions]', e);
    res.status(500).json({ error: 'Transaktionen konnten nicht geladen werden' });
  }
});



// ── Phase 3: Geschenke + Trades ─────────────────────────────────────────








const equipItemSchema = z.object({
  titleId: shopItemIdSchema.nullable().optional(),
  callingCardId: shopItemIdSchema.nullable().optional(),
  themeId: shopItemIdSchema.nullable().optional()
});

publicRouter.post('/shop/equip', requirePersonAuth, (req: any, res) => {
  try {
    const { titleId, callingCardId, themeId } = equipItemSchema.parse(req.body);
    const personId = req.person.id;

    let titleToEquip: string | null = null;
    if (titleId) {
      const item = findShopItem(titleId);
      if (item?.type !== 'title') return res.status(404).json({ error: 'Titel nicht gefunden' });

      const owned = db.prepare('SELECT 1 FROM person_purchases WHERE person_id = ? AND item_id = ?').get(personId, titleId);
      if (!owned) return res.status(403).json({ error: 'Titel nicht im Besitz' });
      titleToEquip = getShopEffectValue(item.type, item.templateKey, item.name);
    }

    let cardToEquip: string | null = null;
    if (callingCardId) {
      const item = findShopItem(callingCardId);
      if (item?.type !== 'calling_card') return res.status(404).json({ error: 'Profilbanner nicht gefunden' });

      const owned = db.prepare('SELECT 1 FROM person_purchases WHERE person_id = ? AND item_id = ?').get(personId, callingCardId);
      if (!owned) return res.status(403).json({ error: 'Visitenkarte nicht im Besitz' });
      cardToEquip = getShopEffectValue(item.type, item.templateKey, item.name);
    }

    let themeToEquip: string | null = null;
    if (themeId) {
      const item = findShopItem(themeId);
      if (item?.type !== 'theme') return res.status(404).json({ error: 'App-Design nicht gefunden' });

      const owned = db.prepare('SELECT 1 FROM person_purchases WHERE person_id = ? AND item_id = ?').get(personId, themeId);
      if (!owned) return res.status(403).json({ error: 'Theme nicht im Besitz' });
      themeToEquip = getShopEffectValue(item.type, item.templateKey, item.name);
    }

    const current = db.prepare(`
      SELECT equipped_title, equipped_calling_card, equipped_theme,
             equipped_title_item_id, equipped_calling_card_item_id, equipped_theme_item_id
      FROM persons WHERE id = ?
    `).get(personId) as any;
    
    const finalTitle = req.body.titleId !== undefined ? titleToEquip : current.equipped_title;
    const finalCard = req.body.callingCardId !== undefined ? cardToEquip : current.equipped_calling_card;
    const finalTheme = req.body.themeId !== undefined ? themeToEquip : current.equipped_theme;
    const finalTitleId = req.body.titleId !== undefined ? titleId ?? null : current.equipped_title_item_id;
    const finalCardId = req.body.callingCardId !== undefined ? callingCardId ?? null : current.equipped_calling_card_item_id;
    const finalThemeId = req.body.themeId !== undefined ? themeId ?? null : current.equipped_theme_item_id;

    db.prepare(`
      UPDATE persons
      SET equipped_title = ?, equipped_calling_card = ?, equipped_theme = ?,
          equipped_title_item_id = ?, equipped_calling_card_item_id = ?, equipped_theme_item_id = ?
      WHERE id = ?
    `).run(finalTitle, finalCard, finalTheme, finalTitleId, finalCardId, finalThemeId, personId);

    logAudit('person', personId, 'EQUIP_ITEMS', { title: finalTitle, card: finalCard, theme: finalTheme }, req.ip);
    res.json({
      success: true,
      title: finalTitle,
      callingCard: finalCard,
      theme: finalTheme,
      equippedItemIds: { title: finalTitleId, calling_card: finalCardId, theme: finalThemeId },
    });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Fehler beim Ausrüsten' });
  }
});

publicRouter.post('/registration-request', registrationRequestLimiter, (req, res) => {
  try {
    // Honeypot field - if filled, it's a bot
    if (req.body.website) {
      // Silently accept but don't process (honeypot)
      return res.json({ success: true });
    }

    const { name, email } = registrationRequestSchema.parse(req.body);
    db.prepare("INSERT INTO registration_requests (name, email) VALUES (?, ?)").run(name, email || null);

    // Notify admin
    db.prepare(`
      INSERT INTO notifications (user_type, title, message, link)
      VALUES ('admin', 'Neue Registrierungsanfrage', ?, '/persons?tab=anfragen')
    `).run(`${name} möchte Mitglied werden.`);
    pushToLinkedAdmins({
      title: 'Neue Registrierungsanfrage',
      body: `${name} möchte Mitglied werden.`,
      url: '/persons?tab=anfragen',
    }).catch((err) => console.error('[push] admin request', err));

    logAudit(null, null, 'REGISTRATION_REQUEST', { name, email }, req.ip);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

publicRouter.post('/register', async (req, res) => {
  try {
    const { code, username, password } = registerWithCodeSchema.parse(req.body);
    let adminRegisterNotice: string | null = null;
    
    // 1. Try to find in registration_requests
    let request = db.prepare("SELECT * FROM registration_requests WHERE code = ? AND status = 'approved'").get(code) as any;
    
    let personId: number;
    let personName: string;

    if (request) {
      personName = request.name;
      const linkedPerson = request.person_id
        ? db.prepare('SELECT id, password_hash FROM persons WHERE id = ?').get(request.person_id) as any
        : null;
      if (linkedPerson?.password_hash) {
        return res.status(409).json({ error: 'Diese Registrierung wurde bereits abgeschlossen' });
      }
      const updateTargetId = linkedPerson?.id as number | undefined;
      if (!isPersonLoginIdentifierAvailable(db, request.name, updateTargetId) ||
          !isPersonLoginIdentifierAvailable(db, username, updateTargetId)) {
        return res.status(409).json({ error: 'Benutzername oder Anzeigename bereits vergeben' });
      }
      const hash = await bcrypt.hash(password, 14);

      personId = db.transaction(() => {
        // Check if person was already auto-created during approval (person_id set but no password)
        if (request.person_id) {
          const existing = db.prepare('SELECT id, password_hash FROM persons WHERE id = ?').get(request.person_id) as any;
          if (existing && !existing.password_hash) {
            db.prepare('UPDATE persons SET username = ?, password_hash = ?, name = COALESCE(name, ?) WHERE id = ?')
              .run(username, hash, request.name, existing.id);
            db.prepare('DELETE FROM registration_requests WHERE id = ?').run(request.id);
            db.prepare(`INSERT INTO notifications (user_type, title, message, link) VALUES ('admin', 'Neues Mitglied registriert', ?, '/persons')`)
              .run(request.name + ' (@' + username + ') hat sein Profil vervollständigt.');
            adminRegisterNotice = request.name + ' (@' + username + ') hat sein Profil vervollständigt.';
            return existing.id;
          }
        }
        
        // Create new person
        const info = db.prepare('INSERT INTO persons (name, username, email, password_hash) VALUES (?, ?, ?, ?)')
          .run(request.name, username, request.email, hash);
        const newId = info.lastInsertRowid as number;
        
        db.prepare('DELETE FROM registration_requests WHERE id = ?').run(request.id);
        db.prepare(`INSERT INTO notifications (user_type, title, message, link) VALUES ('admin', 'Neues Mitglied registriert', ?, '/persons')`)
          .run(request.name + ' (@' + username + ') hat sich erfolgreich registriert.');
        adminRegisterNotice = request.name + ' (@' + username + ') hat sich erfolgreich registriert.';
        return newId;
      })();
    } else {
      // 2. Try to find in global invites table
      const invite = db.prepare('SELECT * FROM invites WHERE code = ?').get(code) as any;
      if (!invite) {
        return res.status(400).json({ error: 'Ungültiger oder nicht genehmigter Registrierungscode' });
      }

      // Check expiry
      if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
        return res.status(400).json({ error: 'Einladungscode abgelaufen' });
      }

      // Check max uses
      if (invite.used_count >= invite.max_uses) {
        return res.status(400).json({ error: 'Maximale Anzahl an Registrierungen für diesen Code erreicht' });
      }

      personName = username;
      if (!isPersonLoginIdentifierAvailable(db, username)) {
        return res.status(409).json({ error: 'Benutzername oder Anzeigename bereits vergeben' });
      }
    const hash = await bcrypt.hash(password, 14);

      personId = db.transaction(() => {
        // Create person
        const info = db.prepare('INSERT INTO persons (name, username, password_hash) VALUES (?, ?, ?)')
          .run(username, username, hash);
        const newId = info.lastInsertRowid as number;

        // Update invite uses count & used_by list
        let usedBy = [];
        try {
          usedBy = JSON.parse(invite.used_by || '[]');
        } catch {}
        usedBy.push(username);

        db.prepare('UPDATE invites SET used_count = used_count + 1, used_by = ? WHERE id = ?')
          .run(JSON.stringify(usedBy), invite.id);

        db.prepare(`INSERT INTO notifications (user_type, title, message, link) VALUES ('admin', 'Neues Mitglied registriert', ?, '/persons')`)
          .run(username + ' (@' + username + ') hat sich per Einladungs-Link registriert.');
        adminRegisterNotice = username + ' (@' + username + ') hat sich per Einladungs-Link registriert.';

        return newId;
      })();
    }

    issuePersonSession(req, res, personId, personName);
    if (adminRegisterNotice) {
      pushToLinkedAdmins({
        title: 'Neues Mitglied registriert',
        body: adminRegisterNotice,
        url: '/persons',
      }).catch((err) => console.error('[push] admin register', err));
    }
    res.json({ success: true });
  } catch (e: any) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(400).json({ error: 'Benutzername ist bereits vergeben' });
    }
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

publicRouter.post('/login', loginLimiter, async (req, res) => {
  try {
    const { username, password } = loginSchema.parse(req.body);
    const person = findPersonForLogin(db, username) as any;

    if (!person || !person.password_hash) {
      logAudit('person', null, 'LOGIN_FAILED', { reason: 'user_not_found_or_no_password', username }, req.ip);
      await bcrypt.compare(password, dummyPasswordHash);
      return res.status(401).json({ error: genericLoginError });
    }

    if (person.locked_until && new Date(person.locked_until) > new Date()) {
      logAudit('person', person.id, 'LOGIN_FAILED', { reason: 'account_locked' }, req.ip);
      return res.status(401).json({ error: genericLoginError });
    }

    if (!(await bcrypt.compare(password, person.password_hash))) {
      const attempts = (person.failed_login_attempts || 0) + 1;
      if (attempts >= 5) {
        const lockedUntil = new Date(Date.now() + 30 * 60000).toISOString();
        db.prepare('UPDATE persons SET failed_login_attempts = ?, locked_until = ? WHERE id = ?').run(attempts, lockedUntil, person.id);
        logAudit('person', person.id, 'LOGIN_FAILED', { reason: 'account_locked_after_attempts' }, req.ip);
        return res.status(401).json({ error: genericLoginError });
      } else {
        db.prepare('UPDATE persons SET failed_login_attempts = ? WHERE id = ?').run(attempts, person.id);
        logAudit('person', person.id, 'LOGIN_FAILED', { reason: 'invalid_password' }, req.ip);
        return res.status(401).json({ error: genericLoginError });
      }
    }

    // Success - Reset counters
    db.prepare('UPDATE persons SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(person.id);

    const session = issuePersonSession(req, res, person.id, person.name);
    loginLimiter.resetKey(buildLoginRateLimitKey(req.ip, username));
    logAudit('person', person.id, 'LOGIN_SUCCESS', { username }, req.ip);
    // Also return token in body for web clients that keep a local fallback
    res.json({ success: true, token: session.token, role: 'member' });
  } catch (e) {
    res.status(400).json({ error: 'Ungültige Eingabedaten' });
  }
});

// Google OAuth Login
publicRouter.post('/auth/google', async (req, res) => {
  try {
    const { credential } = req.body;
    if (!credential) return res.status(400).json({ error: 'Google Token fehlt' });

    // Validate token with Google
    const googleRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!googleRes.ok) return res.status(400).json({ error: 'Ungültiges Google Token' });

    const googleData = await googleRes.json() as any;
    const googleId = googleData.sub;
    const email = googleData.email;
    const name = googleData.name || (email ? email.split('@')[0] : 'User');

    if (!googleId) return res.status(400).json({ error: 'Google ID nicht gefunden' });

    // Check if user exists by google_id
    let person = db.prepare('SELECT * FROM persons WHERE google_id = ?').get(googleId) as any;

    if (!person && email) {
      // Check if user exists by email and link Google account
      person = db.prepare('SELECT * FROM persons WHERE email = ?').get(email) as any;
      if (person) {
        db.prepare('UPDATE persons SET google_id = ?, google_email = ? WHERE id = ?')
          .run(googleId, email, person.id);
      }
    }

    if (!person) {
      // Create a new person without making an existing display-name login ambiguous.
      const baseName = normalizeLoginIdentifier(String(name)).slice(0, 90) || 'User';
      let availableName = baseName;
      let suffix = 2;
      while (!isPersonLoginIdentifierAvailable(db, availableName)) {
        availableName = `${baseName} (${suffix++})`;
      }
      const info = db.prepare('INSERT INTO persons (name, email, google_id, google_email) VALUES (?, ?, ?, ?)')
        .run(availableName, email || null, googleId, email || null);
      person = { id: info.lastInsertRowid, name: availableName };
    }

    // Auto-login (using helper)
    const session = issuePersonSession(req, res, person.id, person.name);

    res.json({ success: true, token: session.token, role: 'member' });
  } catch (e: any) {
    res.status(400).json({ error: 'Google Login fehlgeschlagen' });
  }
});

publicRouter.post('/logout', (req, res) => {
  // Revokes cookies AND the bearer — a session running purely on the
  // Authorization header used to survive logout untouched.
  revokeRequestTokens(req);
  logAudit('person', null, 'LOGOUT', {}, req.ip);
  res.clearCookie('vereinsrunde_person_token', {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/'
  });
  res.clearCookie('vereinsrunde_admin_token', {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/'
  });
  res.json({ success: true });
});

publicRouter.get('/check', requirePersonAuth, (req: any, res) => {
  const isAdmin = !!req.cookies.vereinsrunde_admin_token;
  // Erweitere req.person um xp, jaeger_coins, equipped_title, name, avatar_url,
  // und zähle attended events by type, damit das Level-System im Header sichtbar ist
  // und die Profil-Vitrine Titel korrekt freischalten kann.
  if (req.person?.id) {
    const stats = db.prepare(
      'SELECT xp, jaeger_coins, equipped_title, name, avatar_url FROM persons WHERE id = ?'
    ).get(req.person.id) as {
      xp: number; jaeger_coins: number; equipped_title: string | null;
      name: string; avatar_url: string | null;
    } | undefined;
    if (stats) {
      req.person.xp = stats.xp || 0;
      req.person.jaeger_coins = stats.jaeger_coins || 0;
      req.person.equipped_title = stats.equipped_title;
      if (!req.person.name && stats.name) req.person.name = stats.name;
      if (!req.person.avatar_url && stats.avatar_url) req.person.avatar_url = stats.avatar_url;
    }
    // Attendance stats for the vitrine
    const pastEvents = db.prepare(`
      SELECT e.type
      FROM invitees i
      JOIN events e ON i.event_id = e.id
      WHERE i.person_id = ? AND i.status = 'yes' AND e.date < datetime('now')
    `).all(req.person.id) as { type: string }[];
    const byType: Record<string, number> = {};
    for (const e of pastEvents) byType[e.type] = (byType[e.type] || 0) + 1;
    (req.person as any).attended_count = pastEvents.length;
    (req.person as any).attended_by_type = byType;
  }
  res.json({ user: req.person, isAdmin });
});

publicRouter.get('/dashboard', requirePersonAuth, (req: any, res) => {
  const personId = req.person.id;
  const invitations = db.prepare(`
    SELECT i.*, e.title, e.date, e.location, e.description, e.response_deadline, e.meeting_point, e.type
    FROM invitees i
    JOIN events e ON i.event_id = e.id
    WHERE i.person_id = ?
    ORDER BY e.date ASC
  `).all(personId);
  res.json(invitations);
});

// Leichter Badge-Endpoint für den Header: offene Rückmeldungen auf
// kommende Aktionen (ab heute). Kein Full-Dashboard-Fetch nötig.
publicRouter.get('/pending-rsvps', requirePersonAuth, (req: any, res) => {
  const personId = req.person.id;
  const row = db.prepare(`
    SELECT COUNT(*) AS c
    FROM invitees i
    JOIN events e ON i.event_id = e.id
    WHERE i.person_id = ? AND i.status = 'pending' AND date(e.date) >= date('now')
  `).get(personId) as any;
  res.json({ count: row?.c ?? 0 });
});

// Token-Endpunkte (Antworten, Pinnwand, Packliste, Umfragen) nur noch mit
// Login und nur für den eigenen Token. Früher reichte der Token allein –
// wer ihn hatte (öffentlicher Einladungslink), konnte als diese Person
// handeln. 404 statt 403, damit fremde Tokens nicht bestätigt werden.
function requireOwnInvitee(req: any, res: any, next: any) {
  requirePersonAuth(req, res, () => {
    const invitee = db.prepare('SELECT person_id FROM invitees WHERE token = ?').get(req.params.token) as { person_id: number } | undefined;
    if (!invitee || invitee.person_id !== req.person?.id) {
      return res.status(404).json({ error: 'Einladung nicht gefunden' });
    }
    next();
  });
}

// Nur noch für die Weiterleitung alter /invite/<token>-Links in die App.
publicRouter.get('/invite/:token', requireOwnInvitee, (req, res) => {
  const row = db.prepare('SELECT event_id FROM invitees WHERE token = ?').get(req.params.token) as { event_id: number };
  res.json({ event_id: row.event_id });
});

publicRouter.post('/invite/:token/messages', requireOwnInvitee, (req, res) => {
  try {
    const { message } = messageSchema.parse(req.body);
    const invitee = db.prepare('SELECT event_id, person_id FROM invitees WHERE token = ?').get(req.params.token) as any;
    if (!invitee) return res.status(404).json({ error: 'Einladung nicht gefunden' });

    const info = db.prepare('INSERT INTO event_messages (event_id, person_id, message) VALUES (?, ?, ?)').run(invitee.event_id, invitee.person_id, message);
    logAudit('person', invitee.person_id, 'EVENT_MESSAGE_SENT', { event_id: invitee.event_id, message_id: info.lastInsertRowid }, req.ip);
    
    res.json({ id: info.lastInsertRowid });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

publicRouter.delete('/invite/:token/messages/:msgId', requireOwnInvitee, (req, res) => {
  const invitee = db.prepare('SELECT event_id, person_id FROM invitees WHERE token = ?').get(req.params.token) as any;
  if (!invitee) return res.status(404).json({ error: 'Einladung nicht gefunden' });

  // Security: Only delete if person_id matches!
  const result = db.prepare('DELETE FROM event_messages WHERE id = ? AND event_id = ? AND person_id = ?').run(req.params.msgId, invitee.event_id, invitee.person_id);
  if (result.changes === 0) return res.status(403).json({ error: 'Keine Berechtigung' });
  res.json({ success: true });
});

publicRouter.put('/invite/:token/checklist/:itemId/claim', requireOwnInvitee, (req, res) => {
  const invitee = db.prepare('SELECT person_id, event_id FROM invitees WHERE token = ?').get(req.params.token) as any;
  if (!invitee) return res.status(404).json({ error: 'Einladung nicht gefunden' });
  
  const item = db.prepare('SELECT claimer_person_id FROM checklists WHERE id = ? AND event_id = ?').get(req.params.itemId, invitee.event_id) as any;
  if (!item) return res.status(404).json({ error: 'Checklisteneintrag nicht gefunden' });

  if (item.claimer_person_id !== invitee.person_id) {
    db.prepare('UPDATE checklists SET claimer_person_id = ? WHERE id = ? AND event_id = ?')
      .run(invitee.person_id, req.params.itemId, invitee.event_id);
    
    if (item.claimer_person_id === null) {
      awardXP(invitee.person_id, 50);
    }
  }
  res.json({ success: true });
});

publicRouter.put('/invite/:token/checklist/:itemId/unclaim', requireOwnInvitee, (req, res) => {
  const invitee = db.prepare('SELECT person_id, event_id FROM invitees WHERE token = ?').get(req.params.token) as any;
  if (!invitee) return res.status(404).json({ error: 'Einladung nicht gefunden' });

  db.prepare('UPDATE checklists SET claimer_person_id = NULL WHERE id = ? AND event_id = ? AND claimer_person_id = ?')
    .run(req.params.itemId, invitee.event_id, invitee.person_id);
  res.json({ success: true });
});

publicRouter.post('/invite/:token/polls/:pollId/vote', requireOwnInvitee, (req, res) => {
  try {
    // SECURITY: zod validation + cross-check that the option belongs to
    // the poll. Without that check a malicious user could vote on any
    // option across any poll and skew results.
    const { option_id } = z.object({
      option_id: z.number().int().positive(),
    }).parse(req.body);
    const pollId = parseInt(req.params.pollId, 10);
    if (!Number.isFinite(pollId)) return res.status(400).json({ error: 'Ungültige Poll-ID' });

    const invitee = db.prepare('SELECT person_id FROM invitees WHERE token = ?').get(req.params.token) as any;
    if (!invitee) return res.status(404).json({ error: 'Einladung nicht gefunden' });

    // Make sure the option actually belongs to this poll
    const option = db.prepare('SELECT id FROM poll_options WHERE id = ? AND poll_id = ?').get(option_id, pollId);
    if (!option) return res.status(400).json({ error: 'Ungültige Option für diesen Poll' });

    const personId = invitee.person_id;

    const hasVoted = db.prepare(`
      SELECT 1 FROM poll_responses
      WHERE person_id = ? AND option_id IN (SELECT id FROM poll_options WHERE poll_id = ?)
      LIMIT 1
    `).get(personId, pollId);

    db.transaction(() => {
      db.prepare(`
        DELETE FROM poll_responses
        WHERE person_id = ? AND option_id IN (SELECT id FROM poll_options WHERE poll_id = ?)
      `).run(personId, pollId);
      db.prepare('INSERT INTO poll_responses (option_id, person_id) VALUES (?, ?)').run(option_id, personId);
    })();

    if (!hasVoted) {
      awardXP(personId, 15);
    }
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Stimmabgabe' });
  }
});

publicRouter.get('/notifications', requirePersonAuth, (req: any, res) => {
  const notifs = db.prepare("SELECT * FROM notifications WHERE user_type = 'person' AND user_id = ? ORDER BY created_at DESC LIMIT 50").all(req.person.id);
  res.json(notifs);
});

publicRouter.put('/notifications/:id/read', requirePersonAuth, (req: any, res) => {
  db.prepare("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_type = 'person' AND user_id = ?").run(req.params.id, req.person.id);
  res.json({ success: true });
});

publicRouter.put('/notifications/read-all', requirePersonAuth, (req: any, res) => {
  db.prepare("UPDATE notifications SET is_read = 1 WHERE user_type = 'person' AND user_id = ?").run(req.person.id);
  res.json({ success: true });
});

publicRouter.post('/invite/:token/respond', requireOwnInvitee, respondHandler);
// Alias für den Swipe-RSVP auf dem Dashboard (PersonDashboard ruft
// /api/public/respond/:token auf — historisch ohne /invite/ Pfad).
publicRouter.post('/respond/:token', requireOwnInvitee, respondHandler);

function respondHandler(req: any, res: any) {
  try {
    const { status, comment, guests_count } = respondSchema.parse(req.body);

    // Check deadline
    const invitee = db.prepare('SELECT event_id, person_id, status, responded_at, rsvp_xp_awarded FROM invitees WHERE token = ?').get(req.params.token) as any;
    if (!invitee) return res.status(404).json({ error: 'Einladung nicht gefunden' });
    
    const event = db.prepare('SELECT response_deadline FROM events WHERE id = ?').get(invitee.event_id) as any;
    if (event.response_deadline && new Date() > new Date(event.response_deadline)) {
      return res.status(400).json({ error: 'Die Antwortfrist ist bereits abgelaufen.' });
    }

    let info: any;
    if (status === 'pending') {
      // B2-Undo: Antwort zurücknehmen — Status auf „offen", Kommentar/Gäste/Zeitstempel zurücksetzen.
      const stmt = db.prepare("UPDATE invitees SET status = 'pending', comment = NULL, guests_count = 0, responded_at = NULL WHERE token = ?");
      info = stmt.run(req.params.token);
    } else {
      const stmt = db.prepare('UPDATE invitees SET status = ?, comment = ?, guests_count = ?, responded_at = CURRENT_TIMESTAMP WHERE token = ?');
      info = stmt.run(status, comment ? encrypt(comment) : null, guests_count || 0, req.params.token);
    }
    
    if (info.changes === 0) return res.status(404).json({ error: 'Einladung nicht gefunden' });

    // Gamification: 25 XP nur für die allererste Antwort — `rsvp_xp_awarded`
    // verhindert, dass Undo (Antwort zurücknehmen) und erneutes Antworten
    // doppelt belohnt wird (B2).
    if (status !== 'pending' && invitee.person_id && !invitee.rsvp_xp_awarded) {
      awardXP(invitee.person_id, 25);
      db.prepare('UPDATE invitees SET rsvp_xp_awarded = 1 WHERE token = ?').run(req.params.token);
    }
    
    // Create notification for admin
    const inviteeDetails = db.prepare(`
      SELECT i.name_snapshot, e.title, e.id as event_id
      FROM invitees i JOIN events e ON i.event_id = e.id
      WHERE i.token = ?
    `).get(req.params.token) as any;

    if (inviteeDetails) {
      let statusText = status === 'yes' ? 'zugesagt' : status === 'no' ? 'abgesagt' : status === 'maybe' ? 'mit "Vielleicht" geantwortet' : 'Antwort zurückgezogen';
      db.prepare(`
        INSERT INTO notifications (user_type, title, message, link)
        VALUES ('admin', ?, ?, ?)
      `).run(
        'Neue Antwort',
        `${inviteeDetails.name_snapshot} hat für "${inviteeDetails.title}" ${statusText}.`,
        `/events/${inviteeDetails.event_id}`
      );
      pushToLinkedAdmins({
        title: 'Neue Antwort',
        body: `${inviteeDetails.name_snapshot} hat für „${inviteeDetails.title}“ ${statusText}.`,
        url: `/events/${inviteeDetails.event_id}`,
      }).catch((err) => console.error('[push] admin rsvp', err));
    }

    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
}

// --- PINNWAND / BOARD ROUTES (all authenticated users) ---
// BOARD_CATEGORIES und boardPostSchema sind zentral in api/schemas.ts.

function getBoardPersonId(req: any): number | null {
  if (req.role === 'member') return req.person?.id ?? null;
  const row = db.prepare('SELECT person_id FROM admin_users WHERE id = ?').get(req.admin?.id) as any;
  return row?.person_id ?? null;
}

apiRouter.get('/board/posts', requireAuth, (req: any, res) => {
  const myPersonId = getBoardPersonId(req);
  const posts = db.prepare(`
    SELECT p.id, p.type, p.title, p.content, p.author_person_id, p.author_name, p.created_at,
      p.is_pinned, p.category
    FROM board_posts p
    ORDER BY p.is_pinned DESC, p.created_at DESC
  `).all() as any[];

  const isAdmin = req.role === 'admin';

  // Batch statt N+1: alle Reaktionen, Kommentare und Umfrage-Optionen in
  // wenigen Queries laden (vorher ~6-10 Queries pro Beitrag).
  if (posts.length === 0) return res.json([]);
  const idList = posts.map((p) => p.id).join(',');

  const reactionsByPost: Record<number, Record<string, number>> = {};
  const reactionRows = db.prepare(`
    SELECT post_id, type, COUNT(*) as count FROM board_post_reactions
    WHERE post_id IN (${idList}) GROUP BY post_id, type
  `).all() as { post_id: number; type: string; count: number }[];
  for (const row of reactionRows) {
    (reactionsByPost[row.post_id] ||= {})[row.type] = row.count;
  }

  const myReactions: Record<number, string> = {};
  if (myPersonId) {
    const myRows = db.prepare(
      `SELECT post_id, type FROM board_post_reactions WHERE post_id IN (${idList}) AND person_id = ?`
    ).all(myPersonId) as { post_id: number; type: string }[];
    for (const r of myRows) myReactions[r.post_id] = r.type;
  }

  const commentsByPost: Record<number, any[]> = {};
  const commentRows = db.prepare(`
    SELECT id, post_id, author_name, content, created_at, person_id, parent_id
    FROM board_post_comments WHERE post_id IN (${idList}) ORDER BY created_at ASC
  `).all() as any[];
  for (const c of commentRows) (commentsByPost[c.post_id] ||= []).push(c);

  const optionsByPost: Record<number, any[]> = {};
  const optionRows = db.prepare(`
    SELECT o.id, o.post_id, o.label,
      COUNT(v.id) as vote_count,
      MAX(CASE WHEN v.person_id = ? THEN 1 ELSE 0 END) as i_voted
    FROM board_poll_options o
    LEFT JOIN board_poll_votes v ON v.option_id = o.id
    WHERE o.post_id IN (${idList})
    GROUP BY o.id
  `).all(myPersonId ?? -1) as any[];
  for (const o of optionRows) (optionsByPost[o.post_id] ||= []).push(o);

  const votersByOption: Record<number, { id: number; name: string }[]> = {};
  if (isAdmin) {
    const voterRows = db.prepare(`
      SELECT v.option_id, p.id, p.name FROM board_poll_votes v
      JOIN persons p ON v.person_id = p.id
      WHERE v.option_id IN (SELECT id FROM board_poll_options WHERE post_id IN (${idList}))
      ORDER BY p.name ASC
    `).all() as { option_id: number; id: number; name: string }[];
    for (const v of voterRows) (votersByOption[v.option_id] ||= []).push({ id: v.id, name: v.name });
  }

  const REACTION_TYPES = ['like', 'dislike', 'heart', 'fire'];
  const result = posts.map((post) => {
    const postReactions = reactionsByPost[post.id] || {};
    const reactions: Record<string, number> = {};
    for (const t of REACTION_TYPES) reactions[t] = postReactions[t] ?? 0;

    const enrichedPost = {
      ...post,
      reactions,
      my_reaction: myReactions[post.id] ?? null,
      comments: commentsByPost[post.id] || [],
    };

    if (post.type === 'poll') {
      const options = (optionsByPost[post.id] || []).map((opt: any) =>
        isAdmin ? { ...opt, voters: votersByOption[opt.id] || [] } : opt
      );
      return { ...enrichedPost, options };
    }
    return enrichedPost;
  });

  res.json(result);
});

apiRouter.post('/board/posts', requireAuth, (req: any, res) => {
  try {
    const { type, title, content, options, category } = boardPostSchema.parse(req.body);
    const personId = getBoardPersonId(req);
    const authorName = req.admin?.username ?? 'Unbekannt';

    const info = db.prepare(
      'INSERT INTO board_posts (type, title, content, author_person_id, author_name, category) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(type, title, content ?? null, personId, authorName, category ?? null);

    const postId = info.lastInsertRowid;

    if (type === 'poll' && options) {
      const insertOpt = db.prepare('INSERT INTO board_poll_options (post_id, label) VALUES (?, ?)');
      for (const label of options) insertOpt.run(postId, label);
    }

    // Notify all members with profiles about the new board post
    const notifTitle = type === 'poll' ? `Neue Umfrage: ${title}` : `Neuer Beitrag: ${title}`;
    const notifMessage = `${authorName} hat ${type === 'poll' ? 'eine Umfrage' : 'einen Beitrag'} auf der Pinnwand gepostet.`;
    // Ein INSERT … SELECT statt N Einzel-INSERTs (jeder Einzel-INSERT ein eigener WAL-Commit)
    db.prepare(
      "INSERT INTO notifications (user_type, user_id, title, message, link) SELECT 'person', id, ?, ?, '/pinnwand' FROM persons WHERE password_hash IS NOT NULL"
    ).run(notifTitle, notifMessage);
    db.prepare(
      "INSERT INTO notifications (user_type, user_id, title, message, link) SELECT 'admin', id, ?, ?, '/pinnwand' FROM admin_users"
    ).run(notifTitle, notifMessage);

    // Web-Push an alle, die Push aktiviert haben — die Pinnwand-In-App-Notiz
    // allein wird beim alltäglichen Blick in die App leicht übersehen.
    sendNotificationToAll({
      title: notifTitle,
      body: notifMessage,
      url: '/pinnwand',
      category: 'board',
    }).catch(console.error);

    res.json({ id: postId });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

apiRouter.post('/board/posts/:id/vote', requireAuth, (req: any, res) => {
  const personId = getBoardPersonId(req);
  if (!personId) return res.status(403).json({ error: 'Kein Profil verknüpft' });

  const { optionId } = z.object({ optionId: z.number().int() }).parse(req.body);

  const option = db.prepare('SELECT post_id FROM board_poll_options WHERE id = ?').get(optionId) as any;
  if (!option || String(option.post_id) !== req.params.id)
    return res.status(404).json({ error: 'Option nicht gefunden' });

  // Remove all previous votes for this post by this person, then insert new
  const allOptions = db.prepare('SELECT id FROM board_poll_options WHERE post_id = ?').all(req.params.id) as any[];
  const optionIds = allOptions.map((o: any) => o.id);
  if (optionIds.length) {
    db.prepare(`DELETE FROM board_poll_votes WHERE person_id = ? AND option_id IN (${optionIds.map(() => '?').join(',')})`).run(personId, ...optionIds);
  }
  try {
    db.prepare('INSERT INTO board_poll_votes (option_id, person_id) VALUES (?, ?)').run(optionId, personId);
  } catch (_) {}

  res.json({ success: true });
});

apiRouter.delete('/board/posts/:id/vote', requireAuth, (req: any, res) => {
  const personId = getBoardPersonId(req);
  if (!personId) return res.status(403).json({ error: 'Kein Profil verknüpft' });

  // Remove all votes by this person for the post
  const allOptions = db.prepare('SELECT id FROM board_poll_options WHERE post_id = ?').all(req.params.id) as any[];
  const optionIds = allOptions.map((o: any) => o.id);
  if (optionIds.length) {
    db.prepare(`DELETE FROM board_poll_votes WHERE person_id = ? AND option_id IN (${optionIds.map(() => '?').join(',')})`).run(personId, ...optionIds);
  }
  res.json({ success: true });
});

apiRouter.delete('/board/posts/:id', requireAuth, (req: any, res) => {
  const isAdmin = req.role === 'admin';
  if (!isAdmin)
    return res.status(403).json({ error: 'Keine Berechtigung – nur Admins' });

  const post = db.prepare('SELECT id FROM board_posts WHERE id = ?').get(req.params.id) as any;
  if (!post) return res.status(404).json({ error: 'Beitrag nicht gefunden' });

  db.prepare('DELETE FROM board_posts WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// D1: Admin pinnt/löst einen Beitrag — gepinnte Beiträge erscheinen oben.
apiRouter.put('/board/posts/:id/pin', requireAuth, (req: any, res) => {
  if (req.role !== 'admin') {
    return res.status(403).json({ error: 'Keine Berechtigung – nur Admins' });
  }
  const post = db.prepare('SELECT id, is_pinned FROM board_posts WHERE id = ?').get(req.params.id) as any;
  if (!post) return res.status(404).json({ error: 'Beitrag nicht gefunden' });

  const next = post.is_pinned ? 0 : 1;
  db.prepare('UPDATE board_posts SET is_pinned = ? WHERE id = ?').run(next, req.params.id);
  res.json({ success: true, is_pinned: next });
});

apiRouter.post('/board/posts/:id/react', requireAuth, (req: any, res) => {
  try {
    const personId = getBoardPersonId(req);
    if (!personId) return res.status(403).json({ error: 'Kein Profil verknüpft' });

    const { type } = z.object({ type: z.enum(['like', 'dislike', 'heart', 'fire']) }).parse(req.body);
    const postId = req.params.id;

    // Check if post exists
    const post = db.prepare('SELECT id FROM board_posts WHERE id = ?').get(postId);
    if (!post) return res.status(404).json({ error: 'Beitrag nicht gefunden' });

    const existing = db.prepare('SELECT type FROM board_post_reactions WHERE post_id = ? AND person_id = ?').get(postId, personId) as any;

    if (existing) {
      if (existing.type === type) {
        db.prepare('DELETE FROM board_post_reactions WHERE post_id = ? AND person_id = ?').run(postId, personId);
      } else {
        db.prepare('UPDATE board_post_reactions SET type = ? WHERE post_id = ? AND person_id = ?').run(type, postId, personId);
      }
    } else {
      db.prepare('INSERT INTO board_post_reactions (post_id, person_id, type) VALUES (?, ?, ?)').run(postId, personId, type);
    }

    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

apiRouter.post('/board/posts/:id/comment', requireAuth, (req: any, res) => {
  try {
    const personId = getBoardPersonId(req);
    if (!personId) return res.status(403).json({ error: 'Kein Profil verknüpft' });

    const { content, parent_id } = z.object({
      content: z.string().min(1).max(1000).transform(sanitizeText),
      parent_id: z.number().int().positive().nullable().optional(),
    }).parse(req.body);
    const postId = req.params.id;

    const post = db.prepare('SELECT id FROM board_posts WHERE id = ?').get(postId);
    if (!post) return res.status(404).json({ error: 'Beitrag nicht gefunden' });

    // D3: 1 Ebene — parent muss existieren und selbst Top-Level sein.
    if (parent_id != null) {
      const parent = db.prepare('SELECT id, parent_id FROM board_post_comments WHERE id = ? AND post_id = ?').get(parent_id, postId) as any;
      if (!parent) return res.status(400).json({ error: 'Antwort-Ziel nicht gefunden' });
      if (parent.parent_id != null) return res.status(400).json({ error: 'Antworten auf Antworten sind nicht möglich (1 Ebene)' });
    }

    const person = db.prepare('SELECT name FROM persons WHERE id = ?').get(personId) as any;
    const authorName = person?.name ?? req.admin?.username ?? 'Unbekannt';

    const info = db.prepare(
      'INSERT INTO board_post_comments (post_id, person_id, author_name, content, parent_id) VALUES (?, ?, ?, ?, ?)'
    ).run(postId, personId, authorName, content, parent_id ?? null);

    res.json({ id: info.lastInsertRowid, author_name: authorName, content, created_at: new Date().toISOString(), person_id: personId, parent_id: parent_id ?? null });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

apiRouter.delete('/board/posts/:id/comments/:commentId', requireAuth, (req: any, res) => {
  const personId = getBoardPersonId(req);
  const commentId = req.params.commentId;
  const postId = req.params.id;

  const comment = db.prepare('SELECT person_id FROM board_post_comments WHERE id = ? AND post_id = ?').get(commentId, postId) as any;
  if (!comment) return res.status(404).json({ error: 'Kommentar nicht gefunden' });

  const isAdmin = req.role === 'admin';
  const isAuthor = personId && comment.person_id === personId;

  if (!isAdmin && !isAuthor) {
    return res.status(403).json({ error: 'Keine Berechtigung' });
  }

  // D3: Antworten (1 Ebene) mitlöschen.
  db.prepare('DELETE FROM board_post_comments WHERE id = ? OR parent_id = ?').run(commentId, commentId);
  res.json({ success: true });
});



publicRouter.get('/date-polls', requirePersonAuth, (req: any, res) => {
  const personId = req.person.id;
  // Batch statt N+1: drei Queries für alle Polls, Optionen und Stimmen.
  // Vorher: 1 + 2·Polls Einzel-Queries (bei 5 Polls × 3 Optionen ≈ 31).
  const polls = db.prepare('SELECT * FROM date_polls ORDER BY created_at DESC').all() as any[];
  if (polls.length === 0) return res.json([]);

  const pollIds = polls.map(p => p.id);
  const placeholders = pollIds.map(() => '?').join(',');

  const options = db.prepare(`
    SELECT * FROM date_poll_options WHERE poll_id IN (${placeholders})
  `).all(...pollIds) as any[];
  const optionsByPoll = new Map<number, any[]>();
  for (const opt of options) {
    if (!optionsByPoll.has(opt.poll_id)) optionsByPoll.set(opt.poll_id, []);
    optionsByPoll.get(opt.poll_id)!.push(opt);
  }

  const optionIds = options.map(o => o.id);
  const votes = optionIds.length > 0
    ? db.prepare(`
        SELECT p.id, p.name, dpv.vote_status, dpv.option_id
        FROM date_poll_votes dpv
        JOIN persons p ON dpv.person_id = p.id
        WHERE dpv.option_id IN (${optionIds.map(() => '?').join(',')})
      `).all(...optionIds) as any[]
    : [];
  const votesByOption = new Map<number, any[]>();
  for (const v of votes) {
    if (!votesByOption.has(v.option_id)) votesByOption.set(v.option_id, []);
    votesByOption.get(v.option_id)!.push(v);
  }

  const result = polls.map(poll => {
    const pollOptions = optionsByPoll.get(poll.id) || [];
    const optionsWithVotes = pollOptions.map(opt => {
      const optVotes = votesByOption.get(opt.id) || [];
      const myVote = optVotes.find(v => v.id === personId)?.vote_status || 'pending';
      return {
        ...opt,
        votes: optVotes,
        yes_count: optVotes.filter(v => v.vote_status === 'yes').length,
        maybe_count: optVotes.filter(v => v.vote_status === 'maybe').length,
        no_count: optVotes.filter(v => v.vote_status === 'no').length,
        my_vote: myVote
      };
    });
    return { ...poll, options: optionsWithVotes };
  });
  res.json(result);
});

publicRouter.post('/date-polls/:pollId/vote', requirePersonAuth, (req: any, res) => {
  try {
    const { votes } = datePollVoteSchema.parse(req.body);
    const personId = req.person.id;

    db.transaction(() => {
      for (const v of votes) {
        db.prepare(`
          INSERT INTO date_poll_votes (option_id, person_id, vote_status)
          VALUES (?, ?, ?)
          ON CONFLICT(option_id, person_id) DO UPDATE SET vote_status = excluded.vote_status
        `).run(v.option_id, personId, v.vote_status);
      }
    })();

    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: 'Ungültige Stimmenabgabe' });
  }
});

// --- DATE POLLS API (Admin) ---
adminRouter.get('/date-polls', (req, res) => {
  const polls = db.prepare('SELECT * FROM date_polls ORDER BY created_at DESC').all() as any[];
  const result = polls.map(poll => {
    const options = db.prepare('SELECT * FROM date_poll_options WHERE poll_id = ?').all(poll.id) as any[];
    const optionsWithVotes = options.map(opt => {
      const votes = db.prepare('SELECT p.id, p.name, dpv.vote_status FROM date_poll_votes dpv JOIN persons p ON dpv.person_id = p.id WHERE dpv.option_id = ?').all(opt.id) as any[];
      return {
        ...opt,
        votes,
        yes_count: votes.filter(v => v.vote_status === 'yes').length,
        maybe_count: votes.filter(v => v.vote_status === 'maybe').length,
        no_count: votes.filter(v => v.vote_status === 'no').length
      };
    });
    return { ...poll, options: optionsWithVotes };
  });
  res.json(result);
});

adminRouter.post('/date-polls', (req: any, res) => {
  try {
    const { title, description, deadline, options } = z.object({
      title: z.string().min(1).max(200).transform(sanitizeText),
      description: z.string().max(2000).transform(sanitizeText).optional().nullable(),
      deadline: z.string().optional().nullable(),
      options: z.array(z.object({
        proposed_date: z.string().min(1),
        location: z.string().max(200).transform(sanitizeText).optional().nullable(),
        meeting_point: z.string().max(200).transform(sanitizeText).optional().nullable(),
        type: z.enum(['event', 'wanderung', 'sport', 'demo', 'spontan']).default('event')
      })).min(2).max(10)
    }).parse(req.body);

    const info = db.prepare('INSERT INTO date_polls (title, description, deadline) VALUES (?, ?, ?)').run(title, description || null, deadline || null);
    const pollId = info.lastInsertRowid;

    const insertOpt = db.prepare(`
      INSERT INTO date_poll_options (poll_id, proposed_date, location, meeting_point, type)
      VALUES (?, ?, ?, ?, ?)
    `);

    for (const opt of options) {
      insertOpt.run(pollId, opt.proposed_date, opt.location || null, opt.meeting_point || null, opt.type);
    }

    // Notify all members with profiles (INSERT … SELECT statt N Einzel-INSERTs)
    db.prepare(
      "INSERT INTO notifications (user_type, user_id, title, message, link) SELECT 'person', id, 'Neue Terminabstimmung', ?, '/' FROM persons WHERE password_hash IS NOT NULL"
    ).run(`Neue Abstimmung: "${title}". Bitte stimme ab!`);

    logAudit('admin', req.admin.id, 'DATE_POLL_CREATED', { title, poll_id: pollId }, req.ip);
    res.json({ success: true, id: pollId });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

adminRouter.post('/date-polls/:pollId/finalize', async (req: any, res) => {
  try {
    const { optionId } = z.object({ optionId: z.number().int() }).parse(req.body);
    const pollId = req.params.pollId;

    const poll = db.prepare('SELECT * FROM date_polls WHERE id = ?').get(pollId) as any;
    if (!poll) return res.status(404).json({ error: 'Terminumfrage nicht gefunden' });
    if (poll.is_closed) return res.status(400).json({ error: 'Terminumfrage ist bereits abgeschlossen' });

    const opt = db.prepare('SELECT * FROM date_poll_options WHERE id = ? AND poll_id = ?').get(optionId, pollId) as any;
    if (!opt) return res.status(404).json({ error: 'Option nicht gefunden' });

    // Create new event
    const locationStr = opt.location || 'Ort folgt';
    const coords = await geocodeLocation(locationStr);

    const creator = db.prepare('SELECT person_id FROM admin_users WHERE id = ?').get(req.admin.id) as { person_id: number | null } | undefined;
    const eventInfo = db.prepare(`
      INSERT INTO events (title, description, date, location, meeting_point, type, latitude, longitude, created_by_admin_id, created_by_person_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(poll.title, poll.description, opt.proposed_date, locationStr, opt.meeting_point || null, opt.type, coords?.lat || null, coords?.lon || null, req.admin.id, creator?.person_id ?? null);
    
    const eventId = eventInfo.lastInsertRowid;

    // Close the poll and reference final_event_id
    db.prepare('UPDATE date_polls SET is_closed = 1, final_event_id = ? WHERE id = ?').run(eventId, pollId);

    // Closing a poll only creates the final event and invitations. Penalties are always issued manually by an admin.

    // Find everyone who voted YES or MAYBE and automatically invite them
    const voters = db.prepare(`
      SELECT DISTINCT person_id, vote_status FROM date_poll_votes WHERE option_id = ? AND vote_status IN ('yes', 'maybe')
    `).all(optionId) as { person_id: number; vote_status: string }[];

    const insertInvite = db.prepare('INSERT INTO invitees (event_id, person_id, name_snapshot, token, status) VALUES (?, ?, ?, ?, ?)');
    const insertNotif = db.prepare("INSERT INTO notifications (user_type, user_id, title, message, link) VALUES ('person', ?, ?, ?, ?)");

    db.transaction(() => {
      for (const voter of voters) {
        const person = db.prepare('SELECT name, password_hash FROM persons WHERE id = ?').get(voter.person_id) as any;
        if (person) {
          const token = crypto.randomBytes(32).toString('hex');
          const initialStatus = voter.vote_status;
          insertInvite.run(eventId, voter.person_id, person.name, token, initialStatus);

          if (person.password_hash) {
            insertNotif.run(
              voter.person_id,
              'Aktion festgelegt!',
              `Die Aktion "${poll.title}" wurde festgelegt für ${new Date(opt.proposed_date).toLocaleString('de-DE')}. Du bist als "${initialStatus === 'yes' ? 'Dabei' : 'Vielleicht'}" eingetragen!`,
              `/events/${eventId}`
            );
          }
        }
      }
    })();

    logAudit('admin', req.admin.id, 'DATE_POLL_FINALIZED', { poll_id: pollId, event_id: eventId }, req.ip);
    res.json({ success: true, eventId });
  } catch (e: any) {
    res.status(400).json({ error: 'Fehler beim Finalisieren der Umfrage' });
  }
});

adminRouter.delete('/date-polls/:pollId', (req: any, res) => {
  db.prepare('DELETE FROM date_polls WHERE id = ?').run(req.params.pollId);
  logAudit('admin', req.admin.id, 'DATE_POLL_DELETED', { poll_id: req.params.pollId }, req.ip);
  res.json({ success: true });
});

// --- QR CHECK-IN API (Admin) ---
adminRouter.get('/events/:eventId/checkin-qr', (req: any, res) => {
  const eventId = req.params.eventId;
  const event = db.prepare('SELECT id, title FROM events WHERE id = ?').get(eventId) as any;
  if (!event) return res.status(404).json({ error: 'Event nicht gefunden' });

  // Generate signed token
  const timestamp = Date.now();
  const dataToSign = `${eventId}:${timestamp}`;
  const hmac = crypto.createHmac('sha256', JWT_SECRET).update(dataToSign).digest('hex');
  const token = Buffer.from(JSON.stringify({ eventId: Number(eventId), timestamp, hmac })).toString('base64url');

  res.json({ token, eventTitle: event.title });
});

// --- QR CHECK-IN SVG endpoint (public, serverseitig generiert) ---
// GET /api/public/checkin-qr.svg?eventId=...&token=...
// Liefert ein PNG (default) oder SVG (?format=svg) – kein externer HTTP-Call mehr,
// funktioniert offline + hinter strengen CORS-/CSP-Regeln.
publicRouter.get('/checkin-qr', async (req: any, res) => {
  try {
    const eventId = Number(req.query.eventId);
    const token = String(req.query.token || '');
    const format = (req.query.format || 'png').toString().toLowerCase();

    if (!eventId || !token) {
      return res.status(400).type('text/plain').send('eventId und token erforderlich');
    }

    // Verify token (HMAC muss gültig sein, sonst leeren QR liefern)
    try {
      const decoded = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
      const { eventId: tokenEventId, timestamp, hmac } = decoded;
      if (Number(tokenEventId) !== eventId) {
        return res.status(400).type('text/plain').send('Token stimmt nicht mit Event überein');
      }
      // 24h Gültigkeit
      if (Date.now() - Number(timestamp) > 24 * 60 * 60 * 1000) {
        return res.status(400).type('text/plain').send('Token abgelaufen – bitte neuen Code generieren');
      }
      const expectedHmac = crypto.createHmac('sha256', JWT_SECRET)
        .update(`${tokenEventId}:${timestamp}`).digest('hex');
      if (expectedHmac !== hmac) {
        return res.status(400).type('text/plain').send('Token ungültig');
      }
    } catch {
      return res.status(400).type('text/plain').send('Token-Format ungültig');
    }

    // Origin IMMER aus Request-Header ableiten – nie aus Query-Param
    // (verhindert SSRF/Phishing-QR über ?origin=https://evil.com)
    const origin = `${req.protocol}://${req.get('host')}`;
    const checkinUrl = `${origin.replace(/\/$/, '')}/checkin/${eventId}?token=${encodeURIComponent(token)}`;

    if (format === 'svg') {
      const svg = await QRCode.toString(checkinUrl, {
        type: 'svg',
        errorCorrectionLevel: 'M',
        margin: 2,
        color: { dark: '#141310', light: '#f6f0e6' },
        width: 240,
      });
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'public, max-age=300'); // 5 min
      return res.send(svg);
    }

    // PNG (default) – kompatibel mit <img src=...>
    const png = await QRCode.toBuffer(checkinUrl, {
      type: 'png',
      errorCorrectionLevel: 'M',
      margin: 2,
      color: { dark: '#141310', light: '#f6f0e6' },
      width: 240,
    });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(png);
  } catch (err: any) {
    console.error('[checkin-qr]', err);
    res.status(500).type('text/plain').send('QR-Generierung fehlgeschlagen');
  }
});

// --- QR PROFIL-VISITENKARTE (E1) ---
// GET /api/public/profile-qr?id=123&format=png|svg
// Kodiert den Profil-Link /profil/:id — als Visitenkarte teilbar.
// id optional (Default: eigenes Profil), Origin immer aus dem Request-Header
// (gleiche Sicherheits-Regel wie beim Checkin-QR — nie aus Query-Param).
publicRouter.get('/profile-qr', requirePersonAuth, async (req: any, res) => {
  try {
    const personId = Number(req.query.id) || req.person.id;
    const format = (req.query.format || 'png').toString().toLowerCase();

    const person = db.prepare('SELECT id, name FROM persons WHERE id = ?').get(personId) as { id: number, name: string } | undefined;
    if (!person) {
      return res.status(404).type('text/plain').send('Mitglied nicht gefunden');
    }

    const origin = `${req.protocol}://${req.get('host')}`;
    const profileUrl = `${origin.replace(/\/$/, '')}/profil/${personId}`;

    if (format === 'svg') {
      const svg = await QRCode.toString(profileUrl, {
        type: 'svg',
        errorCorrectionLevel: 'M',
        margin: 2,
        color: { dark: '#141310', light: '#f6f0e6' },
        width: 240,
      });
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.send(svg);
    }

    const png = await QRCode.toBuffer(profileUrl, {
      type: 'png',
      errorCorrectionLevel: 'M',
      margin: 2,
      color: { dark: '#141310', light: '#f6f0e6' },
      width: 240,
    });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(png);
  } catch (err: any) {
    console.error('[profile-qr]', err);
    res.status(500).type('text/plain').send('QR-Generierung fehlgeschlagen');
  }
});

adminRouter.post('/events/:eventId/checkin/manual', (req: any, res) => {
  try {
    const { personId, checkedIn } = z.object({
      personId: z.number().int(),
      checkedIn: z.boolean()
    }).parse(req.body);
    const eventId = req.params.eventId;

    // Fetch previous check-in status
    const prev = db.prepare('SELECT checked_in FROM invitees WHERE event_id = ? AND person_id = ?').get(eventId, personId) as { checked_in: number } | undefined;

    db.prepare(`
      UPDATE invitees
      SET checked_in = ?, checked_in_at = ?
      WHERE event_id = ? AND person_id = ?
    `).run(checkedIn ? 1 : 0, checkedIn ? new Date().toISOString() : null, eventId, personId);

    if (checkedIn && (!prev || prev.checked_in !== 1)) {
      // Award 60 JägerCoins and 100 XP
      db.prepare('UPDATE persons SET jaeger_coins = jaeger_coins + ? WHERE id = ?').run(CHECKIN_REWARD_COINS, personId);
      bookCoins(personId, CHECKIN_REWARD_COINS, 'earn_checkin', 'Check-in bei einer Aktion');
      awardXP(personId, CHECKIN_REWARD_XP);
    } else if (!checkedIn && prev && prev.checked_in === 1) {
      // Deduct 60 JägerCoins (minimum 0) and 100 XP (minimum 0)
      db.prepare('UPDATE persons SET jaeger_coins = MAX(0, jaeger_coins - ?) WHERE id = ?').run(CHECKIN_REWARD_COINS, personId);
      bookCoins(personId, -CHECKIN_REWARD_COINS, 'earn_checkin', 'Check-in zurückgenommen');
      db.prepare('UPDATE persons SET xp = MAX(0, xp - ?) WHERE id = ?').run(CHECKIN_REWARD_XP, personId);
    }

    logAudit('admin', req.admin.id, 'MANUAL_CHECKIN', { event_id: eventId, person_id: personId, checked_in: checkedIn }, req.ip);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: 'Ungültige Check-in Daten' });
  }
});

adminRouter.get('/events/:eventId/checked-in-list', (req, res) => {
  const list = db.prepare(`
    SELECT i.person_id, p.name, i.checked_in, i.checked_in_at
    FROM invitees i
    JOIN persons p ON i.person_id = p.id
    WHERE i.event_id = ?
    ORDER BY p.name ASC
  `).all(req.params.eventId);
  res.json(list);
});

// --- QR CHECK-IN API (Public) ---
// Check-in mit zwei Token-Arten (Sprint-Entscheidung):
// 1) Persönlicher Einladungs-Link (/checkin/:eventId?token=<invitee.token>):
//    Der Token ist das persönliche Geheimnis des Mitglieds — die Person wird
//    aus dem Token abgeleitet. Funktioniert damit auch für den Admin-Scanner
//    (Admin scannt den Link des Mitglieds → DAS Mitglied wird eingecheckt,
//    nicht der Admin). Gleiche Trust-Semantik wie der öffentliche
//    Respond-Endpunkt, der ebenfalls nur über den Token autorisiert.
// 2) HMAC-QR-Token (vom Admin generiert): trägt keine Person → Person kommt
//    aus der Session (Selbst-Checkin, Mitglied scannt eigenen QR).
publicRouter.post('/events/:eventId/checkin', (req: any, res) => {
  try {
    const { token } = z.object({ token: z.string().min(1) }).parse(req.body);
    const eventId = Number(req.params.eventId);

    let personId: number | null = null;
    let tokenKind: 'invite' | 'qr' = 'invite';

    // 1) Invite-Token (hex, 64 Zeichen)? → Person aus der invitees-Zeile.
    const invitee = db.prepare('SELECT person_id FROM invitees WHERE token = ? AND event_id = ?').get(token, eventId) as { person_id: number } | undefined;
    if (invitee) {
      personId = invitee.person_id;
    } else {
      // 2) HMAC-QR-Token (base64url-JSON)? → Person aus der Session, aber
      //    nur wenn eine Mitglieder-Session (oder Admin mit verknüpfter
      //    Person) vorhanden ist — der QR allein identifiziert niemanden.
      let tokenPayload: any;
      try {
        tokenPayload = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
      } catch {
        return res.status(400).json({ error: 'Ungültiger QR-Code (Formatfehler).' });
      }

      const { eventId: tokenEventId, timestamp, hmac } = tokenPayload;

      if (tokenEventId !== eventId) {
        return res.status(400).json({ error: 'QR-Code gehört zu einer anderen Aktion.' });
      }

      const ageMs = Date.now() - timestamp;
      if (ageMs > 10 * 60 * 1000) {
        return res.status(400).json({ error: 'QR-Code abgelaufen. Bitte lass den Admin den Code erneuern.' });
      }

      const dataToSign = `${tokenEventId}:${timestamp}`;
      const expectedHmac = crypto.createHmac('sha256', JWT_SECRET).update(dataToSign).digest('hex');
      if (hmac !== expectedHmac) {
        return res.status(400).json({ error: 'QR-Code Signatur ungültig.' });
      }

      tokenKind = 'qr';

      // QR trägt keine Person → nur mit Mitglieder-Session gültig.
      const { personToken, adminToken } = resolveAuthTokens(req);
      const decoded = personToken
        ? (() => { try { return jwt.verify(personToken, JWT_SECRET) as { id: number; type: string }; } catch { return null; } })()
        : null;
      if (decoded && decoded.type === 'person') {
        personId = decoded.id;
      } else if (adminToken) {
        try {
          const adminDecoded = jwt.verify(adminToken, JWT_SECRET) as { id: number };
          const admin = db.prepare('SELECT person_id FROM admin_users WHERE id = ?').get(adminDecoded.id) as { person_id: number } | undefined;
          personId = admin?.person_id ?? null;
        } catch {
          personId = null;
        }
      }

      if (!personId) {
        return res.status(401).json({ error: 'Bitte melde dich an, um dich per QR-Code einzuchecken.' });
      }
    }

    const prev = db.prepare('SELECT checked_in FROM invitees WHERE event_id = ? AND person_id = ?').get(eventId, personId) as { checked_in: number } | undefined;
    if (!prev) {
      const person = db.prepare('SELECT name FROM persons WHERE id = ?').get(personId) as any;
      const inviteToken = crypto.randomBytes(32).toString('hex');
      db.prepare('INSERT OR IGNORE INTO invitees (event_id, person_id, name_snapshot, token, status) VALUES (?, ?, ?, ?, ?)').run(
        eventId, personId, person.name, inviteToken, 'yes'
      );
    }

    db.prepare(`
      UPDATE invitees
      SET checked_in = 1, checked_in_at = ?, status = 'yes'
      WHERE event_id = ? AND person_id = ?
    `).run(new Date().toISOString(), eventId, personId);

    if (!prev || prev.checked_in !== 1) {
      // Award 60 JägerCoins and 100 XP
      db.prepare('UPDATE persons SET jaeger_coins = jaeger_coins + ? WHERE id = ?').run(CHECKIN_REWARD_COINS, personId);
      bookCoins(personId, CHECKIN_REWARD_COINS, 'earn_checkin', 'Check-in bei einer Aktion');
      awardXP(personId, CHECKIN_REWARD_XP);
    }

    logAudit('person', personId, 'CHECKIN', { event_id: eventId, token: tokenKind }, req.ip);
    
    const event = db.prepare('SELECT title FROM events WHERE id = ?').get(eventId) as any;
    res.json({ success: true, eventTitle: event.title, personId });
  } catch (e: any) {
    res.status(400).json({ error: 'Check-in fehlgeschlagen. Bitte versuche es erneut.' });
  }
});

// Mitfahrten nur für Ersteller, Eingeladene und Altbestand.
publicRouter.use('/events/:id/carpools', requirePersonAuth, (req: any, res, next) => {
  const eventId = Number(req.params.id);
  if (!Number.isFinite(eventId) || !eventVisibleTo(db, eventId, viewerForPerson(db, req.person.id))) {
    return res.status(404).json({ error: 'Event nicht gefunden' });
  }
  next();
});

// --- CARPOOLING / MITFAHRZENTRALE API ---
publicRouter.get('/events/:id/carpools', requirePersonAuth, (req: any, res) => {
  try {
    const eventId = req.params.id;
    const carpools = db.prepare(`
      SELECT c.*, p.name as driver_name, p.avatar_url as driver_avatar
      FROM carpools c
      JOIN persons p ON c.driver_person_id = p.id
      WHERE c.event_id = ?
    `).all(eventId) as any[];

    const result = carpools.map(carpool => {
      const passengers = db.prepare(`
        SELECT p.id, p.name, p.avatar_url
        FROM carpool_passengers cp
        JOIN persons p ON cp.passenger_person_id = p.id
        WHERE cp.carpool_id = ?
      `).all(carpool.id) as any[];
      return { ...carpool, passengers };
    });

    res.json(result);
  } catch (e) {
    res.status(500).json({ error: 'Fahrgemeinschaften konnten nicht geladen werden' });
  }
});

const carpoolSchema = z.object({
  transport_type: z.enum(['car', 'train']).default('car'),
  train_number: z.string().max(50).optional().nullable().transform(v => v ? sanitizeText(v) : v),
  start_location: z.string().min(1, 'Startort ist erforderlich').max(200).transform(sanitizeText),
  start_time: z.string().min(1, 'Startzeit ist erforderlich').max(50),
  max_seats: z.coerce.number().int().min(1, 'Sitze/Plätze müssen mindestens 1 sein').max(50, 'Maximal 50 Plätze erlaubt'),
  notes: z.string().max(500).transform(sanitizeText).optional().nullable()
});

publicRouter.post('/events/:id/carpools', requirePersonAuth, (req: any, res) => {
  try {
    const { transport_type, train_number, start_location, start_time, max_seats, notes } = carpoolSchema.parse(req.body);
    const eventId = req.params.id;
    const personId = req.person.id;

    const exists = db.prepare('SELECT 1 FROM carpools WHERE event_id = ? AND driver_person_id = ?').get(eventId, personId);
    if (exists) {
      return res.status(400).json({ error: 'Du bietest bereits eine Fahrt für diese Aktion an!' });
    }

    const info = db.prepare(`
      INSERT INTO carpools (event_id, driver_person_id, transport_type, train_number, start_location, start_time, max_seats, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(eventId, personId, transport_type, train_number || null, start_location, start_time, max_seats, notes || null);

    res.json({ success: true, carpoolId: info.lastInsertRowid });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Fahrt konnte nicht erstellt werden' });
  }
});

publicRouter.put('/events/:id/carpools/:carpoolId', requirePersonAuth, (req: any, res) => {
  try {
    const { transport_type, train_number, start_location, start_time, max_seats, notes } = carpoolSchema.parse(req.body);
    const eventId = req.params.id;
    const carpoolId = req.params.carpoolId;
    const personId = req.person.id;

    const carpool = db.prepare('SELECT * FROM carpools WHERE id = ? AND event_id = ?').get(carpoolId, eventId) as any;
    if (!carpool) return res.status(404).json({ error: 'Fahrt nicht gefunden' });

    if (carpool.driver_person_id !== personId) {
      return res.status(403).json({ error: 'Nur der Fahrer kann diese Fahrt bearbeiten!' });
    }

    const currentPassengersCount = (db.prepare('SELECT COUNT(*) as cnt FROM carpool_passengers WHERE carpool_id = ?').get(carpoolId) as any)?.cnt || 0;
    if (max_seats < currentPassengersCount) {
      return res.status(400).json({ error: `Es sind bereits ${currentPassengersCount} Mitfahrer eingetragen. Die Sitzplatzanzahl kann nicht geringer sein.` });
    }

    db.prepare(`
      UPDATE carpools
      SET transport_type = ?, train_number = ?, start_location = ?, start_time = ?, max_seats = ?, notes = ?
      WHERE id = ?
    `).run(transport_type, train_number || null, start_location, start_time, max_seats, notes || null, carpoolId);

    // Wenn sich Startort oder Startzeit geändert haben, alle Mitfahrer informieren
    if (carpool.start_location !== start_location || carpool.start_time !== start_time) {
      const passengers = db.prepare('SELECT passenger_person_id FROM carpool_passengers WHERE carpool_id = ?').all(carpoolId) as any[];
      const driver = db.prepare('SELECT name FROM persons WHERE id = ?').get(personId) as any;
      const driverName = driver?.name || 'Der Fahrer';

      for (const p of passengers) {
        db.prepare(`
          INSERT INTO notifications (user_type, user_id, title, message, link)
          VALUES ('person', ?, 'Fahrt geändert 🚗', ?, ?)
        `).run(
          p.passenger_person_id,
          `${driverName} hat Abfahrtsort oder -zeit geändert: ${start_location} (${start_time}).`,
          `/events/${eventId}?tab=carpools`
        );

        sendNotificationToPerson(p.passenger_person_id, {
          title: 'Fahrt geändert 🚗',
          body: `${driverName} hat Startort/Startzeit geändert: ${start_location} (${start_time})`,
          url: `/events/${eventId}?tab=carpools`,
        }).catch(() => {});
      }
    }

    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Fahrt konnte nicht aktualisiert werden' });
  }
});

publicRouter.post('/events/:id/carpools/:carpoolId/join', requirePersonAuth, (req: any, res) => {
  try {
    const carpoolId = req.params.carpoolId;
    const personId = req.person.id;
    const eventId = req.params.id;

    const carpool = db.prepare('SELECT max_seats, driver_person_id FROM carpools WHERE id = ?').get(carpoolId) as any;
    if (!carpool) return res.status(404).json({ error: 'Fahrt nicht gefunden' });

    if (carpool.driver_person_id === personId) {
      return res.status(400).json({ error: 'Als Fahrer bist du bereits in deinem eigenen Auto!' });
    }

    const passengersCountRow = db.prepare('SELECT COUNT(*) as cnt FROM carpool_passengers WHERE carpool_id = ?').get(carpoolId) as any;
    const passengersCount = passengersCountRow?.cnt || 0;
    if (passengersCount >= carpool.max_seats) {
      return res.status(400).json({ error: 'Dieses Auto ist bereits voll!' });
    }

    const inAnother = db.prepare(`
      SELECT 1 FROM carpool_passengers cp
      JOIN carpools c ON cp.carpool_id = c.id
      WHERE c.event_id = ? AND cp.passenger_person_id = ?
    `).get(eventId, personId);
    if (inAnother) {
      return res.status(400).json({ error: 'Du fährst bereits bei einer anderen Fahrgemeinschaft für diese Aktion mit!' });
    }

    db.prepare('INSERT INTO carpool_passengers (carpool_id, passenger_person_id) VALUES (?, ?)').run(carpoolId, personId);

    // Benachrichtigung an den Fahrer
    const passenger = db.prepare('SELECT name FROM persons WHERE id = ?').get(personId) as any;
    const event = db.prepare('SELECT title FROM events WHERE id = ?').get(eventId) as any;
    const passengerName = passenger?.name || 'Ein Mitglied';
    const eventTitle = event?.title || 'Aktion';

    db.prepare(`
      INSERT INTO notifications (user_type, user_id, title, message, link)
      VALUES ('person', ?, 'Neuer Mitfahrer 🚗', ?, ?)
    `).run(
      carpool.driver_person_id,
      `${passengerName} fährt jetzt bei deiner Fahrt für "${eventTitle}" mit.`,
      `/events/${eventId}?tab=carpools`
    );

    sendNotificationToPerson(carpool.driver_person_id, {
      title: 'Neuer Mitfahrer 🚗',
      body: `${passengerName} fährt jetzt bei deiner Fahrt mit!`,
      url: `/events/${eventId}?tab=carpools`,
    }).catch(() => {});

    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: 'Beitritt fehlgeschlagen' });
  }
});

publicRouter.delete('/events/:id/carpools/:carpoolId/leave', requirePersonAuth, (req: any, res) => {
  try {
    const carpoolId = req.params.carpoolId;
    const personId = req.person.id;

    const carpool = db.prepare(`
      SELECT c.driver_person_id, e.title as event_title, e.id as event_id
      FROM carpools c
      JOIN events e ON c.event_id = e.id
      WHERE c.id = ?
    `).get(carpoolId) as any;
    const passenger = db.prepare('SELECT name FROM persons WHERE id = ?').get(personId) as any;

    const info = db.prepare('DELETE FROM carpool_passengers WHERE carpool_id = ? AND passenger_person_id = ?').run(carpoolId, personId);
    if (info.changes === 0) {
      return res.status(400).json({ error: 'Du bist nicht als Mitfahrer eingetragen' });
    }

    if (carpool && carpool.driver_person_id !== personId) {
      const passengerName = passenger?.name || 'Ein Mitglied';
      db.prepare(`
        INSERT INTO notifications (user_type, user_id, title, message, link)
        VALUES ('person', ?, 'Mitfahrer ausgestiegen', ?, ?)
      `).run(
        carpool.driver_person_id,
        `${passengerName} ist aus deiner Fahrt für "${carpool.event_title}" ausgestiegen.`,
        `/events/${carpool.event_id}?tab=carpools`
      );

      sendNotificationToPerson(carpool.driver_person_id, {
        title: 'Mitfahrer ausgestiegen',
        body: `${passengerName} ist aus deiner Fahrt ausgestiegen.`,
        url: `/events/${carpool.event_id}?tab=carpools`,
      }).catch(() => {});
    }

    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: 'Austritt fehlgeschlagen' });
  }
});

publicRouter.delete('/events/:id/carpools/:carpoolId', requirePersonAuth, (req: any, res) => {
  try {
    const carpoolId = req.params.carpoolId;
    const personId = req.person.id;
    const eventId = req.params.id;

    const carpool = db.prepare('SELECT driver_person_id FROM carpools WHERE id = ?').get(carpoolId) as any;
    if (!carpool) return res.status(404).json({ error: 'Fahrt nicht gefunden' });

    if (carpool.driver_person_id !== personId) {
      return res.status(403).json({ error: 'Nur der Fahrer kann dieses Angebot löschen!' });
    }

    // Vor dem Löschen alle Mitfahrer ermitteln, um sie zu warnen
    const passengers = db.prepare(`
      SELECT cp.passenger_person_id
      FROM carpool_passengers cp
      WHERE cp.carpool_id = ?
    `).all(carpoolId) as any[];

    const driver = db.prepare('SELECT name FROM persons WHERE id = ?').get(personId) as any;
    const event = db.prepare('SELECT title FROM events WHERE id = ?').get(eventId) as any;
    const driverName = driver?.name || 'Der Fahrer';
    const eventTitle = event?.title || 'Aktion';

    db.prepare('DELETE FROM carpools WHERE id = ?').run(carpoolId);

    // Alle Mitfahrer informieren
    for (const p of passengers) {
      db.prepare(`
        INSERT INTO notifications (user_type, user_id, title, message, link)
        VALUES ('person', ?, 'Fahrt abgesagt ⚠️', ?, ?)
      `).run(
        p.passenger_person_id,
        `Die Fahrt von ${driverName} für "${eventTitle}" wurde abgesagt. Bitte organisiere deine Anreise neu.`,
        `/events/${eventId}?tab=carpools`
      );

      sendNotificationToPerson(p.passenger_person_id, {
        title: 'Fahrt abgesagt ⚠️',
        body: `Die Fahrt von ${driverName} wurde storniert.`,
        url: `/events/${eventId}?tab=carpools`,
      }).catch(() => {});
    }

    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: 'Fahrt konnte nicht gelöscht werden' });
  }
});

// --- iCal CALENDAR SUBSCRIPTION API ---
// VEVENT-Aufbau inkl. VALARM-Erinnerungen (C2) steckt in src/lib/ical.ts.
// Unterstützt jetzt automatische Serien-Expansion mit Ausnahmen-Filterung
// und wahlweise ?all=1 (alle Events) oder Standard (Zusagen & Vielleicht).
publicRouter.get('/calendar/sync/:syncToken', (req, res) => {
  try {
    let token = req.params.syncToken;
    if (token.endsWith('.ics')) {
      token = token.slice(0, -4);
    }

    const person = db.prepare('SELECT id, name FROM persons WHERE sync_token = ?').get(token) as { id: number; name: string } | undefined;
    if (!person) {
      return res.status(404).send('Ungültiger Synchronisations-Token.');
    }

    const includeAll = req.query.all === '1' || req.query.filter === 'all';
    const statusClause = includeAll ? '' : "AND i.status IN ('yes', 'maybe')";

    const events = db.prepare(`
      SELECT e.id, e.title, e.description, e.date, e.location, e.meeting_point, e.calendar_alarms,
             e.recurrence_pattern, e.recurrence_until, i.status
      FROM invitees i
      JOIN events e ON i.event_id = e.id
      WHERE i.person_id = ? AND (e.is_archived = 0 OR e.date >= date('now', '-30 days')) ${statusClause}
      ORDER BY e.date ASC
    `).all(person.id) as any[];

    const expandedEvents: Array<{
      id: number;
      title: string;
      description?: string | null;
      date: string;
      location?: string | null;
      meeting_point?: string | null;
      status?: string;
      alarms?: string[] | null;
      uid?: string;
    }> = [];

    for (const ev of events) {
      let alarms: string[] | null = null;
      if (ev.calendar_alarms) {
        try {
          const parsed = JSON.parse(ev.calendar_alarms);
          if (Array.isArray(parsed)) alarms = parsed.filter((t) => typeof t === 'string');
        } catch {
          /* Kaputte JSON-Spalte -> Standard-Alarme */
        }
      }

      if (ev.recurrence_pattern && isRecurrencePattern(ev.recurrence_pattern)) {
        // Ausnahmen für diese Serie abfragen (z.B. gecancelte Tage)
        const exceptionRows = db.prepare(`
          SELECT exception_date FROM recurrence_exceptions
          WHERE event_id = ? AND kind = 'cancelled'
        `).all(ev.id) as Array<{ exception_date: string }>;
        const exceptions = exceptionRows.map((r) => r.exception_date);

        const instances = expandRecurringDates({
          baseDate: ev.date,
          pattern: ev.recurrence_pattern,
          until: ev.recurrence_until,
          exceptions,
        });

        for (const inst of instances) {
          const iso = inst.toISOString();
          expandedEvents.push({
            id: ev.id,
            title: ev.title,
            description: ev.description,
            date: iso,
            location: ev.location,
            meeting_point: ev.meeting_point,
            status: ev.status,
            alarms,
            uid: `event-${ev.id}-${inst.getTime()}@jt-orga.de`,
          });
        }
      } else {
        expandedEvents.push({
          id: ev.id,
          title: ev.title,
          description: ev.description,
          date: ev.date,
          location: ev.location,
          meeting_point: ev.meeting_point,
          status: ev.status,
          alarms,
          uid: `event-${ev.id}@jt-orga.de`,
        });
      }
    }

    const ical = buildCalendarIcs({
      calendarName: `Vereinsrunde - ${person.name}`,
      events: expandedEvents,
    });

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="calendar-${person.id}.ics"`);
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.send(ical);
  } catch (e) {
    res.status(500).send('Fehler beim Generieren des Kalenders.');
  }
});

// Ensure photos directory exists
const photosDir = path.join(process.cwd(), 'data', 'photos');
if (!fs.existsSync(photosDir)) {
  fs.mkdirSync(photosDir, { recursive: true });
}

// POST /api/public/events/suggest — submit event suggestions
publicRouter.post('/events/suggest', requirePersonAuth, (req: any, res) => {
  try {
    const personId = req.person.id;
    
    // Check rate limit: max 3 suggestions per person per day
    const today = new Date().toISOString().slice(0, 10);
    const suggestionCount = db.prepare(`
      SELECT COUNT(*) as count 
      FROM event_suggestions 
      WHERE creator_person_id = ? AND date(created_at) = date(?)
    `).get(personId, today) as { count: number };

    if (suggestionCount.count >= 3) {
      return res.status(429).json({ error: 'Du kannst maximal 3 Event-Vorschläge pro Tag einreichen.' });
    }

    const { title, description, proposed_date, location, type } = req.body;
    if (!title || title.trim() === '') {
      return res.status(400).json({ error: 'Titel ist erforderlich' });
    }

    const sanitizedTitle = sanitizeText(title.trim());
    const sanitizedDesc = description ? sanitizeText(description.trim()) : null;
    const sanitizedLocation = location ? sanitizeText(location.trim()) : null;

    db.prepare(`
      INSERT INTO event_suggestions (title, description, proposed_date, location, type, creator_person_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(sanitizedTitle, sanitizedDesc, proposed_date || null, sanitizedLocation, type || 'event', personId);

    // Notify admins
    const person = db.prepare('SELECT name FROM persons WHERE id = ?').get(personId) as { name: string } | undefined;
    const creatorName = person?.name || 'Ein Mitglied';
    db.prepare(`
      INSERT INTO notifications (user_type, title, message, link)
      VALUES ('admin', 'Neuer Event-Vorschlag', ?, '/orga#vorschlaege')
    `).run(`@${creatorName} hat das Event „${sanitizedTitle}“ vorgeschlagen.`);
    pushToLinkedAdmins({
      title: 'Neuer Aktionsvorschlag',
      body: `${creatorName} hat „${sanitizedTitle}“ vorgeschlagen.`,
      url: '/orga#vorschlaege',
    }).catch((err) => console.error('[push] admin suggestion', err));

    // Award XP
    awardXP(personId, 10);

    res.json({ success: true, xpAwarded: 10 });
  } catch (e) {
    res.status(500).json({ error: 'Fehler beim Speichern des Vorschlags.' });
  }
});

// GET /api/public/events/suggestions — view own suggestions
// GET /api/public/photos/:filename — serve event photos
publicRouter.get('/photos/:filename', (req, res) => {
  const filename = req.params.filename;
  // Security check: prevent directory traversal
  if (filename.includes('/') || filename.includes('..') || filename.includes('\\')) {
    return res.status(400).send('Ungültiger Dateiname');
  }
  const filePath = path.join(process.cwd(), 'data', 'photos', filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).send('Datei nicht gefunden');
  }
  res.sendFile(filePath);
});

// POST /api/public/events/:id/photos — upload a photo (binary body)
publicRouter.post('/events/:id/photos', requirePersonAuth, async (req: any, res) => {
  try {
    const eventId = parseInt(req.params.id, 10);
    if (!Number.isFinite(eventId)) return res.status(400).json({ error: 'Ungültige Event-ID' });
    const personId = req.person.id;
    const viewer = viewerForPerson(db, personId);
    if (!eventVisibleTo(db, eventId, viewer)) {
      return res.status(404).json({ error: 'Event nicht gefunden' });
    }

    // Einladung oder Ersteller. Admin-Bypass nur für den Altbestand ohne Ersteller.
    const isAdmin = !!req.cookies.vereinsrunde_admin_token;
    const invitee = db.prepare('SELECT 1 FROM invitees WHERE event_id = ? AND person_id = ?').get(eventId, personId);
    const owner = db.prepare('SELECT created_by_admin_id, created_by_person_id FROM events WHERE id = ?').get(eventId) as { created_by_admin_id: number | null; created_by_person_id: number | null } | undefined;
    const legacyPublic = !!owner && owner.created_by_admin_id == null && owner.created_by_person_id == null;
    if (!invitee && !isEventCreator(db, eventId, viewer) && !(isAdmin && legacyPublic)) {
      return res.status(403).json({ error: 'Keine Berechtigung (keine Einladung für dieses Event)' });
    }

    let buffer: Buffer;
    try {
      buffer = await readBodyAsBuffer(req, 1024 * 1024 * 200); // Max 200MB
    } catch (err: any) {
      if (err.message === 'Limit exceeded') {
        return res.status(413).json({ error: 'Datei ist zu groß (max. 200MB).' });
      }
      throw err;
    }

    if (!buffer || buffer.length === 0) {
      return res.status(400).json({ error: 'Datei ist leer oder fehlt.' });
    }

    // SECURITY: magic-byte check — the client-supplied Content-Type and
    // X-File-Name extension are not trusted. We derive the real file type
    // from the first 12 bytes and reject anything that isn't a real image.
    const detected = detectImageMagic(buffer.length >= 12 ? buffer.subarray(0, 12) : buffer);
    if (!detected) {
      return res.status(400).json({ error: 'Datei ist kein gültiges Bild (Magic-Byte-Check fehlgeschlagen).' });
    }

    // SECURITY: hard cap 50MB for binary-body uploads (the 200MB cap was
    // generous; 50MB is plenty for any photo).
    if (buffer.length > 50 * 1024 * 1024) {
      return res.status(413).json({ error: 'Datei ist zu groß (max. 50MB).' });
    }

    // Use a random filename with the real extension detected from magic bytes
    // — NEVER the extension from the client header.
    const filename = `${eventId}-${Date.now()}-${crypto.randomBytes(8).toString('hex')}${detected.ext}`;
    const filePath = path.join(photosDir, filename);

    // Make sure the resolved path is still under photosDir (defeats traversal
    // even if path.join is somehow fooled by a weird filename).
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(path.resolve(photosDir) + path.sep)) {
      return res.status(400).json({ error: 'Ungültiger Dateipfad' });
    }

    fs.writeFileSync(filePath, buffer);

    db.prepare(`
      INSERT INTO event_photos (event_id, person_id, filename)
      VALUES (?, ?, ?)
    `).run(eventId, personId, filename);

    // Award +5 XP for active community contribution (uploading photo)
    awardXP(personId, 5);

    res.json({ success: true, filename, xpAwarded: 5 });
  } catch (e) {
    res.status(500).json({ error: 'Foto-Upload fehlgeschlagen.' });
  }
});

// GET /api/public/events/:id/photos — get photos for an event
publicRouter.get('/events/:id/photos', requirePersonAuth, (req: any, res) => {
  try {
    const eventId = parseInt(req.params.id, 10);
    if (!Number.isFinite(eventId)) return res.status(400).json({ error: 'Ungültige Event-ID' });

    // Check if user is invited to this event
    const personId = req.person.id;
    const viewer = viewerForPerson(db, personId);
    const invitee = db.prepare('SELECT 1 FROM invitees WHERE event_id = ? AND person_id = ?').get(eventId, personId);
    if (!invitee && !isEventCreator(db, eventId, viewer)) {
      return res.status(403).json({ error: 'Keine Berechtigung' });
    }

    const photos = db.prepare(`
      SELECT ep.id, ep.filename, ep.created_at, ep.person_id, p.name as creator_name
      FROM event_photos ep
      JOIN persons p ON ep.person_id = p.id
      WHERE ep.event_id = ?
      ORDER BY ep.created_at DESC
    `).all(eventId) as any[];

    const isAdmin = !!req.cookies.vereinsrunde_admin_token;
    const result = photos.map(p => ({
      id: p.id,
      url: `/api/public/photos/${p.filename}`,
      created_at: p.created_at,
      creator_name: p.creator_name,
      is_own: p.person_id === personId || isAdmin
    }));

    res.json(result);
  } catch (e) {
    res.status(500).json({ error: 'Fotos konnten nicht geladen werden.' });
  }
});

// DELETE /api/public/events/:id/photos/:photoId — delete a photo (only own photo, unless admin)
publicRouter.delete('/events/:id/photos/:photoId', requirePersonAuth, (req: any, res) => {
  try {
    const eventId = parseInt(req.params.id, 10);
    const photoId = parseInt(req.params.photoId, 10);
    const personId = req.person.id;
    const isAdmin = !!req.cookies.vereinsrunde_admin_token;

    if (!Number.isFinite(eventId) || !Number.isFinite(photoId)) {
      return res.status(400).json({ error: 'Ungültige Parameter' });
    }

    const photo = db.prepare('SELECT * FROM event_photos WHERE id = ? AND event_id = ?').get(photoId, eventId) as any;
    if (!photo) return res.status(404).json({ error: 'Foto nicht gefunden' });

    // Security: must be owner OR admin
    if (photo.person_id !== personId && !isAdmin) {
      return res.status(403).json({ error: 'Keine Berechtigung zum Löschen dieses Fotos.' });
    }

    // Delete file
    const filePath = path.join(photosDir, photo.filename);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    // Delete DB record
    db.prepare('DELETE FROM event_photos WHERE id = ?').run(photoId);

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Foto konnte nicht gelöscht werden.' });
  }
});

// --- GEAR SHARE ---
publicRouter.get('/gear', requirePersonAuth, (req: any, res) => {
  try {
    const items = db.prepare(`
      SELECT g.*, p.name as person_name, p.username as person_username, p.avatar_url as person_avatar_url
      FROM gear_share g
      JOIN persons p ON g.person_id = p.id
      ORDER BY g.created_at DESC
    `).all();
    res.json(items);
  } catch (e) {
    res.status(500).json({ error: 'Gear konnte nicht geladen werden' });
  }
});

const gearSchema = z.object({
  title: z.string().min(1).max(100).transform(sanitizeText),
  description: z.string().max(1000).optional().nullable().transform(s => s ? sanitizeText(s) : s),
  type: z.enum(['offer', 'request'])
});

publicRouter.post('/gear', requirePersonAuth, (req: any, res) => {
  try {
    const { title, description, type } = gearSchema.parse(req.body);
    const personId = req.person.id;

    db.prepare(`
      INSERT INTO gear_share (person_id, title, description, type)
      VALUES (?, ?, ?, ?)
    `).run(personId, title, description || null, type);

    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Daten' });
  }
});

publicRouter.delete('/gear/:id', requirePersonAuth, (req: any, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const personId = req.person.id;
    
    const item = db.prepare('SELECT person_id FROM gear_share WHERE id = ?').get(id) as any;
    if (!item) return res.status(404).json({ error: 'Eintrag nicht gefunden' });

    const isAdmin = !!req.cookies.vereinsrunde_admin_token;
    if (item.person_id !== personId && !isAdmin) {
      return res.status(403).json({ error: 'Keine Berechtigung' });
    }

    db.prepare('DELETE FROM gear_share WHERE id = ?').run(id);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Fehler beim Löschen' });
  }
});

// --- QR CHECK-IN ---
publicRouter.post('/events/:id/checkin', requirePersonAuth, (req: any, res) => {
  try {
    const eventId = parseInt(req.params.id, 10);
    const personId = req.person.id;

    const invitee = db.prepare('SELECT * FROM invitees WHERE event_id = ? AND person_id = ?').get(eventId, personId) as any;
    if (!invitee) {
      return res.status(403).json({ error: 'Du bist nicht für dieses Event eingeladen' });
    }

    if (invitee.checked_in === 1) {
      return res.status(400).json({ error: 'Bereits eingecheckt' });
    }

    db.prepare(`
      UPDATE invitees 
      SET checked_in = 1, checked_in_at = CURRENT_TIMESTAMP 
      WHERE id = ?
    `).run(invitee.id);

    awardXP(personId, 20);

    res.json({ success: true, message: 'Check-In erfolgreich! +20 XP' });
  } catch (e) {
    res.status(500).json({ error: 'Check-In fehlgeschlagen' });
  }
});
