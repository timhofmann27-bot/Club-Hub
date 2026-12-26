import crypto from 'node:crypto';
import { DEFAULT_TEAM_ID, type TeamId } from '../db/teams.ts';
import { JWT_SECRET } from './session.ts';

/**
 * QR-Code „Vor Ort einchecken“. Aktions-Nummern gibt es in jedem Team, deshalb
 * unterschreibt der Server das Team mit. Im ersten Team bleibt das alte Format,
 * damit schon angezeigte Codes weiter gelten.
 */
function signature(eventId: number, timestamp: number, team: TeamId): string {
  const prefix = team === DEFAULT_TEAM_ID ? '' : `${team}:`;
  return crypto.createHmac('sha256', JWT_SECRET).update(`${prefix}${eventId}:${timestamp}`).digest('hex');
}

export function signCheckin(eventId: number, team: TeamId, timestamp = Date.now()): string {
  return Buffer.from(JSON.stringify({ eventId, timestamp, hmac: signature(eventId, timestamp, team) })).toString('base64url');
}

/** Stimmt die Unterschrift? Alter und Aktion prüft der Aufrufer. */
export function checkinTokenValid(token: string, team: TeamId): boolean {
  try {
    const { eventId, timestamp, hmac } = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
    const expected = Buffer.from(signature(eventId, timestamp, team));
    const given = Buffer.from(String(hmac));
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  } catch {
    return false;
  }
}
