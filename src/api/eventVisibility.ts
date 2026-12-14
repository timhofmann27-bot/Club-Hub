import type { Router } from 'express';

// Register on the real router so Express path normalization also applies to authorization.
export function registerAdminEventVisibility(router: Router, db: SqlDb) {
  router.use('/events/:eventId', (req: any, res, next) => {
    // The only static /events/* subtree must keep its own routing.
    const id = String(req.params.eventId);
    if (id.toLowerCase() === 'suggestions') return next();
    if (!/^\d+$/.test(id)) return res.status(404).json({ error: 'Event not found' });
    if (!req.admin?.id) return next();
    const eventId = Number(id);
    if (!eventVisibleTo(db, eventId, viewerForAdmin(db, req.admin.id))) {
      return res.status(404).json({ error: 'Event not found' });
    }
    next();
  });
}

type SqlDb = {
  prepare(sql: string): any;
};

export type EventViewer = {
  adminId: number | null;
  personId: number | null;
};

/**
 * Sichtbarkeit eines Events.
 * Alte Events (kein Ersteller gespeichert) bleiben für alle sichtbar.
 * Neue Events sieht der erstellende Admin, die verknüpfte Person und
 * jede eingeladene Person. Sonst niemand.
 *
 * Bind-Reihenfolge von visibilityParams():
 * adminId, personId, personId, personId
 */
export function visibleEventPredicate(alias = 'e'): string {
  return `(
    (${alias}.created_by_admin_id IS NULL AND ${alias}.created_by_person_id IS NULL)
    OR ${alias}.created_by_admin_id = ?
    OR ${alias}.created_by_person_id = ?
    OR EXISTS (
      SELECT 1 FROM invitees vis_i
      WHERE vis_i.event_id = ${alias}.id AND vis_i.person_id = ?
    )
    OR EXISTS (
      SELECT 1 FROM admin_users vis_a
      WHERE vis_a.id = ${alias}.created_by_admin_id AND vis_a.person_id = ?
    )
  )`;
}

export function visibilityParams(viewer: EventViewer): [number, number, number, number] {
  const adminId = viewer.adminId ?? -1;
  const personId = viewer.personId ?? -1;
  return [adminId, personId, personId, personId];
}

export function viewerForAdmin(db: SqlDb, adminId: number): EventViewer {
  const row = db.prepare('SELECT person_id FROM admin_users WHERE id = ?').get(adminId) as
    | { person_id: number | null }
    | undefined;
  return { adminId, personId: row?.person_id ?? null };
}

export function viewerForPerson(db: SqlDb, personId: number): EventViewer {
  const row = db.prepare('SELECT id FROM admin_users WHERE person_id = ? LIMIT 1').get(personId) as
    | { id: number }
    | undefined;
  return { adminId: row?.id ?? null, personId };
}

export function eventVisibleTo(db: SqlDb, eventId: number, viewer: EventViewer): boolean {
  const row = db
    .prepare(`SELECT 1 AS ok FROM events e WHERE e.id = ? AND ${visibleEventPredicate('e')}`)
    .get(eventId, ...visibilityParams(viewer));
  return !!row;
}

export function isEventCreator(db: SqlDb, eventId: number, viewer: EventViewer): boolean {
  const row = db
    .prepare('SELECT created_by_admin_id, created_by_person_id FROM events WHERE id = ?')
    .get(eventId) as { created_by_admin_id: number | null; created_by_person_id: number | null } | undefined;
  if (!row) return false;
  if (viewer.adminId != null && row.created_by_admin_id === viewer.adminId) return true;
  if (viewer.personId != null && row.created_by_person_id === viewer.personId) return true;
  if (viewer.personId != null && row.created_by_admin_id != null) {
    const link = db
      .prepare('SELECT 1 AS ok FROM admin_users WHERE id = ? AND person_id = ?')
      .get(row.created_by_admin_id, viewer.personId);
    if (link) return true;
  }
  return false;
}
