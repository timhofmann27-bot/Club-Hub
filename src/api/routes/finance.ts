import { Router } from 'express';
import { z } from 'zod';
import { db, decrypt, encrypt } from '../../db/index.ts';
import { formatEuro } from '../../lib/merchPricing.ts';
import { describePenalty } from '../../lib/penaltyCatalog.ts';
import {
  addPeople, createDue, deleteDue, DueError, getDue, listDues, setDueStatus, takeReminder,
} from '../../services/duesService.ts';
import { issuePenalties, listPenalties, PenaltyError, setPenaltyStatus } from '../../services/penaltyService.ts';
import { logAudit, requireAuth, requireFinance } from '../helpers.ts';
import { dueSchema, duePeopleSchema, dueStatusSchema, issuePenaltySchema, penaltyStatusSchema } from '../schemas.ts';
import { sendNotificationToPerson } from './push.ts';

/**
 * Beiträge und Strafen – für Admins und Rollen mit Kassenrecht (Schatzmeister).
 * Deshalb getrennt von admin.ts, wo alles nur Admins offensteht.
 */
export const penaltiesRouter = Router();
export const duesRouter = Router();
/** Auswahl beim Vergeben: alle Mitglieder, auch ohne App-Konto. Mehr als Name und Bild braucht die Kasse nicht. */
export const financePeopleRouter = Router();

for (const router of [penaltiesRouter, duesRouter, financePeopleRouter]) router.use(requireAuth, requireFinance);

// req.admin gibt es auch bei Mitgliedern (mit der Personen-ID) – hier zählt nur die Rolle.
const adminIdOf = (req: any): number | null => (req.role === 'admin' ? req.admin.id : null);
const audit = (req: any, action: string, details: object) =>
  logAudit(req.role === 'admin' ? 'admin' : 'person', adminIdOf(req) ?? req.person.id, action, details, req.ip);

function sendError(res: any, e: any, fallback: string) {
  if (e instanceof PenaltyError || e instanceof DueError) return res.status(e.status).json({ error: e.message });
  if (e instanceof z.ZodError) return res.status(400).json({ error: e.issues[0]?.message || 'Ungültige Eingabe' });
  console.error(`[finance] ${fallback}:`, e);
  return res.status(500).json({ error: fallback });
}

const positiveId = (value: string): number => z.coerce.number({ message: 'Ungültige ID' }).int('Ungültige ID').positive('Ungültige ID').parse(value);

function notify(personId: number, title: string, message: string, critical = false): void {
  try {
    db.prepare("INSERT INTO notifications (user_type, user_id, title, message, link) VALUES ('person', ?, ?, ?, '/satzung?tab=meine')")
      .run(personId, title, message);
    sendNotificationToPerson(personId, { title, body: message, url: '/satzung?tab=meine', critical, category: 'penalties' }).catch(console.error);
  } catch (e) {
    console.error(`[finance] Benachrichtigung für Person ${personId} fehlgeschlagen:`, e);
  }
}

financePeopleRouter.get('/', (_req, res) => {
  res.json(db.prepare('SELECT id, name, avatar_url FROM persons WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE').all());
});

// ==================== STRAFEN ====================
// GET /api/admin/penalties?status=open|done|all
penaltiesRouter.get('/', (req: any, res) => {
  const raw = String(req.query.status ?? 'open');
  const status = raw === 'done' || raw === 'all' ? raw : 'open';
  res.json(listPenalties(db, { status, adminId: adminIdOf(req) }, decrypt));
});

// Katalogeintrag an Mitglieder vergeben
penaltiesRouter.post('/', (req: any, res) => {
  try {
    const data = issuePenaltySchema.parse(req.body);
    const result = issuePenalties(
      db,
      { personIds: data.person_ids, catalogId: data.catalog_id, eventId: data.event_id ?? null, note: data.note ?? null, adminId: adminIdOf(req) },
      encrypt,
    );
    const message = describePenalty({ title: result.title, in_kind_penalty: result.inKindPenalty, amount_cents: result.amountCents });
    for (const person of result.persons) {
      audit(req, 'PENALTY_ISSUED', {
        person_id: person.id, person_name: person.name, catalog_id: data.catalog_id, title: result.title, event_id: data.event_id ?? null,
      });
      notify(person.id, 'Strafe erhalten', message, true);
    }
    res.json({ success: true, created: result.created });
  } catch (e) {
    sendError(res, e, 'Strafe konnte nicht vergeben werden');
  }
});

// Status: open | done (erledigt) | revoked (aufgehoben)
penaltiesRouter.patch('/:id', (req: any, res) => {
  try {
    const id = positiveId(req.params.id);
    const { status } = penaltyStatusSchema.parse(req.body);
    const row = setPenaltyStatus(db, id, status, adminIdOf(req));
    audit(req, 'PENALTY_STATUS', { penalty_id: id, person_id: row.person_id, status });
    res.json({ success: true });
  } catch (e) {
    sendError(res, e, 'Status konnte nicht geändert werden');
  }
});

// ==================== BEITRÄGE ====================
const describeDue = (due: { title: string; amount_cents: number; due_date: string | null }): string =>
  `${due.title}: ${formatEuro(due.amount_cents)}${due.due_date ? `, fällig am ${due.due_date.split('-').reverse().join('.')}` : ''}`;

duesRouter.get('/', (_req, res) => {
  res.json(listDues(db));
});

duesRouter.post('/', (req: any, res) => {
  try {
    const data = dueSchema.parse(req.body);
    const id = createDue(db, data as Required<typeof data>);
    audit(req, 'DUE_CREATED', { due_id: id, title: data.title, amount_cents: data.amount_cents, people: data.person_ids.length });
    data.person_ids.forEach((personId) => notify(personId, 'Neuer Beitrag', describeDue(getDue(db, id))));
    res.status(201).json({ id });
  } catch (e) {
    sendError(res, e, 'Beitrag konnte nicht angelegt werden');
  }
});

duesRouter.post('/:id/persons', (req: any, res) => {
  try {
    const id = positiveId(req.params.id);
    const added = addPeople(db, id, duePeopleSchema.parse(req.body).person_ids);
    audit(req, 'DUE_PEOPLE_ADDED', { due_id: id, person_ids: added });
    added.forEach((personId) => notify(personId, 'Neuer Beitrag', describeDue(getDue(db, id))));
    res.json({ added: added.length });
  } catch (e) {
    sendError(res, e, 'Mitglieder konnten nicht hinzugefügt werden');
  }
});

duesRouter.patch('/:id/persons/:personId', (req: any, res) => {
  try {
    const [id, personId] = [positiveId(req.params.id), positiveId(req.params.personId)];
    const { status } = dueStatusSchema.parse(req.body);
    setDueStatus(db, id, personId, status, req.person.id);
    audit(req, 'DUE_STATUS', { due_id: id, person_id: personId, status });
    res.json({ success: true });
  } catch (e) {
    sendError(res, e, 'Status konnte nicht geändert werden');
  }
});

duesRouter.post('/:id/remind', (req: any, res) => {
  try {
    const id = positiveId(req.params.id);
    const people = takeReminder(db, id);
    people.forEach((personId) => notify(personId, 'Beitrag noch offen', describeDue(getDue(db, id))));
    audit(req, 'DUE_REMINDED', { due_id: id, people: people.length });
    res.json({ reminded: people.length });
  } catch (e) {
    sendError(res, e, 'Erinnerung konnte nicht gesendet werden');
  }
});

duesRouter.delete('/:id', (req: any, res) => {
  try {
    const due = deleteDue(db, positiveId(req.params.id));
    audit(req, 'DUE_DELETED', { due_id: due.id, title: due.title });
    res.json({ success: true });
  } catch (e) {
    sendError(res, e, 'Beitrag konnte nicht gelöscht werden');
  }
});
