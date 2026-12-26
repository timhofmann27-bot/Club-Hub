import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { runInTeam } from '../../db/teams.ts';
import { EVENT_TYPE_PRESETS, presetTypes } from '../../lib/eventTypes.ts';
import { AccountDeletionError } from '../../services/accountDeletion.ts';
import { createTeam, deleteTeam, leaveTeam, TeamError } from '../../services/teamService.ts';
import { logAudit, registrationLimiter, requireAccount, requireAuth, requireFullAdmin } from '../helpers.ts';
import { sanitizeText } from '../schemas.ts';

/** /api/public/teams – gründen, verlassen, löschen */
export const teamsRouter = Router();
/** /api/admin/team-roles – Rollen wie Trainer oder Schatzmeister */
export const teamRolesRouter = Router();

function sendError(res: any, e: any) {
  if (e instanceof TeamError || e instanceof AccountDeletionError) return res.status(e.status).json({ error: e.message });
  if (e instanceof z.ZodError) return res.status(400).json({ error: e.issues[0]?.message || 'Ungültige Eingabe' });
  if (e?.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Diese Rolle gibt es schon.' });
  console.error('[teams]', e);
  return res.status(500).json({ error: 'Das hat nicht geklappt. Bitte versuche es noch einmal.' });
}

const plainText = (max: number, missing: string) =>
  z.string().max(max, `Höchstens ${max} Zeichen`).transform((v) => sanitizeText(v).replace(/&amp;/g, '&')).pipe(z.string().trim().min(2, missing));

const createSchema = z.object({
  name: plainText(60, 'Bitte gib deinem Team einen Namen'),
  preset: z.enum(EVENT_TYPE_PRESETS.map((p) => p.id) as [string, ...string[]]).optional(),
});

teamsRouter.post('/', registrationLimiter, requireAccount, (req: any, res) => {
  try {
    const { name, preset } = createSchema.parse(req.body);
    const id = createTeam(req.account.id, name, preset ? presetTypes(preset) : null);
    runInTeam(id, () => logAudit('admin', null, 'TEAM_CREATED', { name }, req.ip));
    res.status(201).json({ id, name });
  } catch (e) {
    sendError(res, e);
  }
});

teamsRouter.post('/leave', requireAuth, (req: any, res) => {
  try {
    leaveTeam(req.person.id);
    logAudit('person', req.person.id, 'TEAM_LEFT', {}, req.ip);
    res.json({ success: true });
  } catch (e) {
    sendError(res, e);
  }
});

teamsRouter.delete('/current', requireAuth, requireFullAdmin, (req: any, res) => {
  try {
    const { name } = z.object({ name: z.string().max(100) }).parse(req.body);
    deleteTeam(name);
    res.json({ success: true });
  } catch (e) {
    sendError(res, e);
  }
});

// ==================== ROLLEN ====================
teamRolesRouter.use(requireAuth, requireFullAdmin);

const roleSchema = z.object({ name: plainText(30, 'Name fehlt'), can_finance: z.boolean() });
const idsSchema = z.object({ role_ids: z.array(z.number().int().positive()).max(50) });

teamRolesRouter.get('/', (_req, res) => {
  const roles = db.prepare('SELECT id, name, can_finance FROM team_roles ORDER BY name').all() as { id: number; name: string; can_finance: number }[];
  const members = db.prepare('SELECT person_id FROM person_roles WHERE role_id = ?').pluck();
  res.json(roles.map((r) => ({ ...r, can_finance: r.can_finance === 1, person_ids: members.all(r.id) })));
});

teamRolesRouter.post('/', (req: any, res) => {
  try {
    const { name, can_finance } = roleSchema.parse(req.body);
    const id = Number(db.prepare('INSERT INTO team_roles (name, can_finance) VALUES (?, ?)').run(name, can_finance ? 1 : 0).lastInsertRowid);
    logAudit('admin', req.admin.id, 'ROLE_CREATED', { id, name, can_finance }, req.ip);
    res.status(201).json({ id });
  } catch (e) {
    sendError(res, e);
  }
});

teamRolesRouter.put('/person/:personId', (req: any, res) => {
  try {
    const { role_ids } = idsSchema.parse(req.body);
    const personId = Number(req.params.personId);
    if (!db.prepare('SELECT 1 FROM persons WHERE id = ? AND deleted_at IS NULL').get(personId)) throw new TeamError(404, 'Mitglied nicht gefunden');
    db.transaction(() => {
      db.prepare('DELETE FROM person_roles WHERE person_id = ?').run(personId);
      const add = db.prepare('INSERT OR IGNORE INTO person_roles (person_id, role_id) SELECT ?, id FROM team_roles WHERE id = ?');
      role_ids.forEach((id) => add.run(personId, id));
    })();
    logAudit('admin', req.admin.id, 'ROLES_ASSIGNED', { person_id: personId, role_ids }, req.ip);
    res.json({ success: true });
  } catch (e) {
    sendError(res, e);
  }
});

teamRolesRouter.put('/:id', (req: any, res) => {
  try {
    const { name, can_finance } = roleSchema.parse(req.body);
    if (!db.prepare('UPDATE team_roles SET name = ?, can_finance = ? WHERE id = ?').run(name, can_finance ? 1 : 0, req.params.id).changes) {
      throw new TeamError(404, 'Rolle nicht gefunden');
    }
    logAudit('admin', req.admin.id, 'ROLE_UPDATED', { id: Number(req.params.id), name, can_finance }, req.ip);
    res.json({ success: true });
  } catch (e) {
    sendError(res, e);
  }
});

teamRolesRouter.delete('/:id', (req: any, res) => {
  db.prepare('DELETE FROM team_roles WHERE id = ?').run(req.params.id);
  logAudit('admin', req.admin.id, 'ROLE_DELETED', { id: Number(req.params.id) }, req.ip);
  res.json({ success: true });
});
