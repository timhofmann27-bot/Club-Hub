import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getAccountsDb } from '../db/accounts.ts';
import { closeTeamDb, createTeamDb, db, getTeamDb, teamName } from '../db/index.ts';
import { currentTeamId, DEFAULT_TEAM_ID, runInTeam, teamDir, type TeamId } from '../db/teams.ts';
import type { EventTypeDef } from '../lib/eventTypes.ts';
import { AccountDeletionError, deletePersonAccount } from './accountDeletion.ts';
import {
  addMembership, deleteTeamlessAccount, getAccount, isTeamAdmin, membershipsOf, promoteToAdmin, removeMembership,
} from './accountService.ts';
import { saveEventTypes } from './eventTypeService.ts';

/** Teams gründen, verlassen und löschen. Tests: tests/multiTeam.test.ts */
export class TeamError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Vorerst gründet nur der Betreiber Teams; TEAM_CREATION=everyone öffnet es für alle Konten. */
export const mayCreateTeam = (accountId: number): boolean =>
  process.env.TEAM_CREATION === 'everyone' || membershipsOf(accountId).some((m) => m.teamId === DEFAULT_TEAM_ID && isTeamAdmin(m));

function saveSetting(key: string, value: string): void {
  db.prepare('INSERT INTO system_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

/** Neues Team; wer es gründet, wird sein erster Admin. */
export function createTeam(accountId: number, name: string, eventTypes: EventTypeDef[] | null): TeamId {
  if (!mayCreateTeam(accountId)) throw new TeamError(403, 'Neue Teams kann zurzeit nur der Betreiber anlegen.');
  const account = getAccount(accountId)!;
  const [first] = membershipsOf(accountId);
  const personName = first
    ? getTeamDb(first.teamId).prepare('SELECT name FROM persons WHERE id = ?').pluck().get(first.personId) as string
    : account.display_name || account.username;

  const id = crypto.randomBytes(8).toString('hex');
  try {
    createTeamDb(id);
    runInTeam(id, () => getAccountsDb().transaction(() => db.transaction(() => {
      const personId = Number(db.prepare('INSERT INTO persons (name, username) VALUES (?, ?)').run(personName, account.username).lastInsertRowid);
      addMembership(accountId, personId, personName);
      promoteToAdmin(personId);
      saveSetting('team_name', name);
      if (eventTypes) saveEventTypes(db, eventTypes);
    })())());
    return id;
  } catch (e) {
    // Halb angelegtes Team wieder wegräumen; der Ordner ist eben erst entstanden.
    closeTeamDb(id);
    fs.rmSync(teamDir(id), { recursive: true, force: true });
    throw e;
  }
}

const label = (id: TeamId) => teamName(id) ?? 'deinem Team';

function assertNotLastAdmin(m: { teamId: TeamId; personId: number }): void {
  if (!isTeamAdmin(m) || (getTeamDb(m.teamId).prepare('SELECT COUNT(*) FROM admin_users').pluck().get() as number) > 1) return;
  throw new AccountDeletionError(400, m.teamId === DEFAULT_TEAM_ID
    ? `Du bist der letzte Admin in „${label(m.teamId)}“. Mach zuerst jemand anderen zum Admin (Einstellungen → Verein).`
    : `Du bist der letzte Admin in „${label(m.teamId)}“. Mach zuerst jemand anderen zum Admin oder lösche das Team (Einstellungen → Verein).`);
}

/** Verlässt das aktuelle Team. Persönliches wird gelöscht, Beiträge für andere bleiben anonym stehen. */
export function leaveTeam(personId: number): { cancelledOrders: number; removedAdminAccount: boolean } {
  assertNotLastAdmin({ teamId: currentTeamId(), personId });
  const result = deletePersonAccount(db, personId);
  removeMembership(personId);
  return result;
}

/** Löscht das Konto und das Profil in jedem Team. Erst prüfen, dann löschen – nichts bleibt halb. */
export function deleteAccount(accountId: number): { cancelledOrders: number; removedAdminAccount: boolean } {
  const teams = membershipsOf(accountId);
  teams.forEach(assertNotLastAdmin);
  const total = { cancelledOrders: 0, removedAdminAccount: false };
  for (const m of teams) {
    const r = runInTeam(m.teamId, () => leaveTeam(m.personId));
    total.cancelledOrders += r.cancelledOrders;
    total.removedAdminAccount ||= r.removedAdminAccount;
  }
  deleteTeamlessAccount(accountId);
  return total;
}

const trashDir = path.join(teamDir(DEFAULT_TEAM_ID), 'teams-deleted');
const KEEP_DAYS = 30;

/** Löscht das aktuelle Team. Die Dateien liegen noch 30 Tage in data/teams-deleted/. */
export function deleteTeam(typedName: string): void {
  const id = currentTeamId();
  if (id === DEFAULT_TEAM_ID) throw new TeamError(400, 'Das erste Team lässt sich nicht löschen.');
  const name = teamName(id) ?? 'LÖSCHEN';
  if (typedName.trim().toLocaleLowerCase('de') !== name.toLocaleLowerCase('de')) throw new TeamError(400, 'Der Name stimmt nicht überein.');
  const accounts = getAccountsDb();
  const memberships = accounts.prepare('SELECT * FROM memberships WHERE team_id = ?').all(id);
  closeTeamDb(id);
  fs.mkdirSync(trashDir, { recursive: true, mode: 0o700 });
  const target = path.join(trashDir, `${id}_${Date.now()}`);
  fs.renameSync(teamDir(id), target);
  // Zum Zurückholen: Ordner nach data/teams/<id> verschieben, Mitgliedschaften wieder eintragen.
  fs.writeFileSync(path.join(target, 'mitgliedschaften.json'), JSON.stringify(memberships), { mode: 0o600 });
  accounts.transaction(() => {
    accounts.prepare('DELETE FROM password_reset_requests WHERE team_id = ?').run(id);
    accounts.prepare('DELETE FROM teams WHERE id = ?').run(id); // Mitgliedschaften und Anfragen gehen per Fremdschlüssel mit.
  })();
}

/** Hintergrundjob: gelöschte Teams nach 30 Tagen endgültig entfernen, samt Backups. */
export function purgeDeletedTeams(now = Date.now()): void {
  if (!fs.existsSync(trashDir)) return;
  for (const entry of fs.readdirSync(trashDir)) {
    const [, id, deletedAt] = /^([a-f0-9]{16})_(\d+)$/.exec(entry) ?? [];
    if (!id || now - Number(deletedAt) < KEEP_DAYS * 86_400_000) continue;
    fs.rmSync(path.join(trashDir, entry), { recursive: true, force: true });
    fs.rmSync(path.join(process.cwd(), 'backups', 'teams', id), { recursive: true, force: true });
    console.log(`[Teams] ${id} endgültig gelöscht`);
  }
}
