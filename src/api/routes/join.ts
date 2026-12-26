import { Router } from 'express';
import type { SafeParseReturnType } from 'zod';
import { getAccountsDb, isLoginNameFree } from '../../db/accounts.ts';
import { outsideTeam, runInTeam } from '../../db/teams.ts';
import { createAccount, LoginNameTakenError, type Credentials } from '../../services/accountService.ts';
import {
  approveJoinRequest, inInvitedTeam, joinTeam, listJoinRequests, previewInvite, rejectJoinRequest, RegistrationError, type JoinResult,
} from '../../services/registrationService.ts';
import { issueSession, logAudit, requireAccount, requireAuth, requireFullAdmin } from '../helpers.ts';
import { joinTeamSchema } from '../schemas.ts';
import { pushToLinkedAdmins } from './push.ts';

function sendError(res: any, e: unknown): void {
  if (e instanceof RegistrationError) return res.status(e.status).json({ error: e.message });
  if (e instanceof LoginNameTakenError || (e as any)?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
    return res.status(409).json({ error: 'Der Benutzername ist schon vergeben. Bitte wähle einen anderen.' });
  }
  console.error('[beitreten]', e);
  res.status(500).json({ error: 'Das hat nicht geklappt. Bitte später noch einmal versuchen.' });
}

function announce(req: any, result: JoinResult): void {
  if (result.personId) logAudit('person', result.personId, 'TEAM_JOINED', {}, req.ip);
  pushToLinkedAdmins({ title: result.title, body: result.notice, url: result.link })
    .catch((err) => console.error('[push] Beitritt', err));
}

// Pflichtfelder sichern die Schemas; ohne `strict` leitet zod sie als optional ab.
interface RegisterInput { username?: string; password?: string; name?: string; code?: string }

/** Konto anlegen und, falls ein Code dabei ist, gleich beitreten. Beides oder nichts. */
export async function register(
  req: any, res: any, parsed: SafeParseReturnType<any, RegisterInput>, method: 'password' | 'google',
  credentials: (data: RegisterInput) => Promise<Credentials>,
) {
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Ungültige Eingabedaten' });
  const { username, name, code } = parsed.data;
  try {
    // Erst prüfen, dann hashen: Für ungültige Angaben keine teure bcrypt-Runde.
    if (!isLoginNameFree(username)) throw new LoginNameTakenError();
    if (code) inInvitedTeam(code, () => previewInvite(code));
    const secret = await credentials(parsed.data);
    const { accountId, joined } = getAccountsDb().transaction(() => {
      const id = createAccount(username, name || null, secret);
      return { accountId: id, joined: code ? inInvitedTeam(code, () => joinTeam(id, code, name)) : null };
    })();
    issueSession(res, accountId);
    const audit = () => logAudit('person', joined?.personId ?? null, 'REGISTERED', { method }, req.ip);
    if (joined) runInTeam(joined.teamId, () => { audit(); announce(req, joined); });
    else outsideTeam(audit);
    res.json({ success: true, status: joined?.status ?? 'account' });
  } catch (e) {
    sendError(res, e);
  }
}

/** Eingehängt unter /api/public/join. */
export const joinRouter = Router();

joinRouter.get('/:code', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    res.json(inInvitedTeam(req.params.code, () => previewInvite(req.params.code)));
  } catch (e) {
    sendError(res, e);
  }
});

joinRouter.post('/', requireAccount, (req: any, res) => {
  const parsed = joinTeamSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Ungültige Eingabedaten' });
  try {
    const { code, name } = parsed.data;
    const result = inInvitedTeam(code, () => {
      const joined = joinTeam(req.account.id, code, name);
      announce(req, joined);
      return joined;
    });
    res.json({ status: result.status, team: result.teamId });
  } catch (e) {
    sendError(res, e);
  }
});

/** Eingehängt unter /api/admin/join-requests. */
export const joinRequestsRouter = Router();
joinRequestsRouter.use(requireAuth, requireFullAdmin);

joinRequestsRouter.get('/', (_req, res) => {
  res.json(listJoinRequests().map(({ id, name, username, personId, createdAt }) => ({ id, name, username, personId, createdAt })));
});

joinRequestsRouter.post('/:id/approve', (req: any, res) => {
  try {
    const { personId, name } = approveJoinRequest(Number(req.params.id));
    logAudit('admin', req.admin.id, 'JOIN_REQUEST_APPROVED', { person_id: personId, name }, req.ip);
    res.json({ success: true });
  } catch (e) {
    sendError(res, e);
  }
});

joinRequestsRouter.post('/:id/reject', (req: any, res) => {
  try {
    rejectJoinRequest(Number(req.params.id));
    logAudit('admin', req.admin.id, 'JOIN_REQUEST_REJECTED', { request_id: Number(req.params.id) }, req.ip);
    res.json({ success: true });
  } catch (e) {
    sendError(res, e);
  }
});
