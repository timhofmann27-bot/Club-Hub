import crypto from 'crypto';
import type { Database as BetterSqliteDatabase } from 'better-sqlite3';
import { sanitizeText } from './schemas.ts';

type Db = BetterSqliteDatabase;

export type GuestStatus = 'yes' | 'no';

export type GuestPublicView = {
  title: string;
  date: string;
  location?: string;
  meeting_point?: string;
  response: null | { name: string; status: GuestStatus };
};

export type GuestAdminView = {
  token: string | null;
  revoked: boolean;
  guests: Array<{
    id: number;
    name: string;
    status: GuestStatus;
    created_at: string;
    updated_at: string | null;
  }>;
};

const MAX_GUESTS = 200;
const TOKEN_RE = /^[a-f0-9]{64}$/;

export class GuestLinkError extends Error {
  code: 'not_found' | 'invalid_name' | 'invalid_status' | 'event_missing' | 'revoked' | 'full';

  constructor(code: GuestLinkError['code']) {
    super(code);
    this.name = 'GuestLinkError';
    this.code = code;
  }
}

function newToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function validGuestSecrets(secrets: unknown): string[] {
  if (!Array.isArray(secrets)) return [];
  const clean = secrets.filter((item): item is string => typeof item === 'string' && TOKEN_RE.test(item));
  return [...new Set(clean)].slice(0, 20);
}

export function normalizeGuestName(raw: unknown): string {
  if (typeof raw !== 'string') throw new GuestLinkError('invalid_name');
  const cleaned = sanitizeText(raw).replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || cleaned.length > 60) throw new GuestLinkError('invalid_name');
  return cleaned;
}

function normalizeStatus(raw: unknown): GuestStatus {
  if (raw !== 'yes' && raw !== 'no') throw new GuestLinkError('invalid_status');
  return raw;
}

type LinkRow = { id: number; token: string; revoked_at: string | null };
type EventRow = { title: string; date: string; location: string; meeting_point: string | null };
type GuestRow = { id: number; name: string; status: GuestStatus; secret: string };

function loadActiveLink(db: Db, token: string): { link: LinkRow; event: EventRow } {
  if (!TOKEN_RE.test(token)) throw new GuestLinkError('not_found');
  const link = db.prepare(
    'SELECT id, token, revoked_at FROM event_guest_links WHERE token = ?'
  ).get(token) as LinkRow | undefined;
  if (!link || link.revoked_at) throw new GuestLinkError('not_found');
  const event = db.prepare(
    'SELECT title, date, location, meeting_point FROM events WHERE id = (SELECT event_id FROM event_guest_links WHERE id = ?)'
  ).get(link.id) as EventRow | undefined;
  if (!event) throw new GuestLinkError('not_found');
  return { link, event };
}

function hashSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

function findGuest(db: Db, linkId: number, secrets: string[]): { id: number; name: string; status: GuestStatus; raw: string } | null {
  if (secrets.length === 0) return null;
  const hashes = secrets.map(hashSecret);
  const guest = db.prepare(
    `SELECT id, name, status, secret FROM event_guests
     WHERE link_id = ? AND secret IN (${hashes.map(() => '?').join(',')})
     ORDER BY updated_at DESC, id DESC
     LIMIT 1`
  ).get(linkId, ...hashes) as GuestRow | undefined;
  if (!guest) return null;
  const raw = secrets.find((item) => hashSecret(item) === guest.secret);
  if (!raw) return null;
  return { id: guest.id, name: guest.name, status: guest.status, raw };
}

function toPublic(event: EventRow, guest: { name: string; status: GuestStatus } | null): GuestPublicView {
  const view: GuestPublicView = {
    title: event.title,
    date: event.date,
    response: guest ? { name: guest.name, status: guest.status } : null,
  };
  if (guest?.status === 'yes') {
    view.location = event.location;
    if (event.meeting_point) view.meeting_point = event.meeting_point;
  }
  return view;
}

export function createGuestLink(db: Db, eventId: number, createdBy: string | null): { token: string } {
  const event = db.prepare('SELECT id FROM events WHERE id = ?').get(eventId) as { id: number } | undefined;
  if (!event) throw new GuestLinkError('event_missing');
  const existing = db.prepare(
    'SELECT id, token, revoked_at FROM event_guest_links WHERE event_id = ?'
  ).get(eventId) as LinkRow | undefined;
  if (existing?.revoked_at) throw new GuestLinkError('revoked');
  if (existing) return { token: existing.token };
  const token = newToken();
  try {
    db.prepare(
      'INSERT INTO event_guest_links (event_id, token, created_by) VALUES (?, ?, ?)'
    ).run(eventId, token, createdBy);
  } catch (error) {
    const again = db.prepare(
      'SELECT token, revoked_at FROM event_guest_links WHERE event_id = ?'
    ).get(eventId) as { token: string; revoked_at: string | null } | undefined;
    if (again && !again.revoked_at) return { token: again.token };
    throw error;
  }
  return { token };
}

export function rotateGuestLink(db: Db, eventId: number, createdBy: string | null): { token: string } {
  const existing = db.prepare(
    'SELECT id FROM event_guest_links WHERE event_id = ?'
  ).get(eventId) as { id: number } | undefined;
  if (!existing) throw new GuestLinkError('not_found');
  const token = newToken();
  db.prepare(
    'UPDATE event_guest_links SET token = ?, revoked_at = NULL, created_by = ? WHERE id = ?'
  ).run(token, createdBy, existing.id);
  return { token };
}

export function revokeGuestLink(db: Db, eventId: number): void {
  const result = db.prepare(
    'UPDATE event_guest_links SET revoked_at = CURRENT_TIMESTAMP WHERE event_id = ? AND revoked_at IS NULL'
  ).run(eventId);
  if (result.changes === 0) {
    const existing = db.prepare('SELECT id FROM event_guest_links WHERE event_id = ?').get(eventId);
    if (!existing) throw new GuestLinkError('not_found');
  }
}

export function getGuestLinkAdmin(db: Db, eventId: number): GuestAdminView {
  const link = db.prepare(
    'SELECT id, token, revoked_at FROM event_guest_links WHERE event_id = ?'
  ).get(eventId) as LinkRow | undefined;
  if (!link) return { token: null, revoked: false, guests: [] };
  const guests = db.prepare(
    `SELECT id, name, status, created_at, updated_at
     FROM event_guests WHERE link_id = ? ORDER BY created_at ASC, id ASC`
  ).all(link.id) as GuestAdminView['guests'];
  return {
    token: link.revoked_at ? null : link.token,
    revoked: Boolean(link.revoked_at),
    guests,
  };
}

export function deleteGuest(db: Db, eventId: number, guestId: number): boolean {
  const result = db.prepare(
    'DELETE FROM event_guests WHERE id = ? AND event_id = ?'
  ).run(guestId, eventId);
  return result.changes > 0;
}

export function viewGuestLink(db: Db, token: string, secrets: unknown): GuestPublicView {
  const { link, event } = loadActiveLink(db, token);
  const guest = findGuest(db, link.id, validGuestSecrets(secrets));
  return toPublic(event, guest);
}

export function respondGuestLink(
  db: Db,
  token: string,
  secrets: unknown,
  input: { name: unknown; status: unknown },
): { view: GuestPublicView; secret: string } {
  const { link, event } = loadActiveLink(db, token);
  const name = normalizeGuestName(input.name);
  const status = normalizeStatus(input.status);
  const known = validGuestSecrets(secrets);
  const existing = findGuest(db, link.id, known);
  if (existing) {
    db.prepare(
      'UPDATE event_guests SET name = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).run(name, status, existing.id);
    return { view: toPublic(event, { name, status }), secret: existing.raw };
  }
  const count = db.prepare(
    'SELECT COUNT(*) AS count FROM event_guests WHERE link_id = ?'
  ).get(link.id) as { count: number };
  if (count.count >= MAX_GUESTS) throw new GuestLinkError('full');
  const secret = newToken();
  db.prepare(
    'INSERT INTO event_guests (link_id, event_id, name, status, secret) VALUES (?, (SELECT event_id FROM event_guest_links WHERE id = ?), ?, ?, ?)'
  ).run(link.id, link.id, name, status, hashSecret(secret));
  return { view: toPublic(event, { name, status }), secret };
}
