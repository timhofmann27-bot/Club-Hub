import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Teams: Jedes Team hat eine eigene Datenbankdatei und eigene Bilderordner.
 * Welches Team gerade gemeint ist, steht im Kontext der laufenden Anfrage bzw.
 * des laufenden Hintergrundjobs. Ohne Kontext gibt es keinen Zugriff – nie ein
 * Ersatz-Team. Plan: docs/PLAN_TEAMS.md, Tests: tests/teams.test.ts
 */
export type TeamId = string;

/** Der ursprüngliche Verein. Seine Dateien bleiben direkt in data/. */
export const DEFAULT_TEAM_ID: TeamId = '1';

const TEAM_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const dataDir = path.join(process.cwd(), 'data');
const teamsDir = path.join(dataDir, 'teams');
const context = new AsyncLocalStorage<TeamId>();

export function assertTeamId(id: string): TeamId {
  if (!TEAM_ID.test(id)) throw new Error('Ungültige Team-ID');
  return id;
}

export function runInTeam<T>(id: TeamId, fn: () => T): T {
  return context.run(assertTeamId(id), fn);
}

export function currentTeamId(): TeamId {
  const id = context.getStore();
  if (!id) throw new Error('Kein Team-Kontext: Zugriff außerhalb von runInTeam()');
  return id;
}

/** Wie currentTeamId, aber ohne Fehler: null, wenn die Anfrage zu keinem Team gehört. */
export const contextTeamId = (): TeamId | null => context.getStore() ?? null;

/** Führt `fn` ohne Team aus, auch wenn die Anfrage schon eines hat. */
export const outsideTeam = <T>(fn: () => T): T => context.exit(fn);

export function teamDir(id: TeamId): string {
  return assertTeamId(id) === DEFAULT_TEAM_ID ? dataDir : path.join(teamsDir, id);
}

/** Bilderordner des aktuellen Teams; wird bei Bedarf angelegt. */
export function teamFilesDir(kind: 'photos' | 'merch'): string {
  const dir = path.join(teamDir(currentTeamId()), kind);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Backups des aktuellen Teams – Admins sehen nur die eigenen. */
export function teamBackupDir(): string {
  const id = currentTeamId();
  const root = path.join(process.cwd(), 'backups');
  return id === DEFAULT_TEAM_ID ? root : path.join(root, 'teams', id);
}

export function listTeamIds(): TeamId[] {
  const others = fs.existsSync(teamsDir)
    ? fs.readdirSync(teamsDir).filter((id) =>
      TEAM_ID.test(id) && id !== DEFAULT_TEAM_ID && fs.existsSync(path.join(teamsDir, id, 'data.db'))).sort()
    : [];
  return [DEFAULT_TEAM_ID, ...others];
}

/** Hintergrundjob nacheinander für jedes Team; ein Fehler hält die anderen nicht auf. */
export async function forEachTeam(label: string, job: () => unknown): Promise<void> {
  for (const id of listTeamIds()) {
    try {
      await runInTeam(id, async () => job());
    } catch (err) {
      console.error(`[${label}] Team ${id}:`, err);
    }
  }
}
