import { Router } from 'express';
import { db, requirePersonAuth } from '../helpers.ts';
import { viewerForPerson, visibilityParams, visibleEventPredicate } from '../eventVisibility.ts';

export const calendarRouter = Router();

type CalendarEventRow = {
  id: number;
  title: string;
  date: string;
  location: string | null;
  type: string;
  description: string | null;
  recurrence_pattern: string | null;
  recurrence_until: string | null;
  participant_count: number;
  my_status: string | null;
  response_deadline: string | null;
};

calendarRouter.get('/events', requirePersonAuth, (req, res) => {
  // Return all non-archived and recent archived events for calendar display
  // Include recurrence pattern events + den RSVP-Status des Nutzers (C1:
  // farbige Zusage-Dots im Kalender).
  const personId = (req as any).person?.id ?? null;
  const viewer = viewerForPerson(db, personId ?? -1);
  const visible = visibilityParams(viewer);
  const events = db.prepare(`SELECT e.id, e.title, e.date, e.location, e.type, e.description,
    e.recurrence_pattern, e.recurrence_until,
    (SELECT COUNT(*) FROM invitees i WHERE i.event_id = e.id) as participant_count,
    (SELECT i.status FROM invitees i WHERE i.event_id = e.id AND i.person_id = ?) as my_status,
    e.response_deadline
  FROM events e
  -- Klammern nötig: ohne sie band AND stärker als OR, und nicht
  -- archivierte Serien kamen zusätzlich hier mit → doppelt im Kalender.
  WHERE (e.is_archived = 0 OR e.date >= date('now', '-30 days'))
    AND e.recurrence_pattern IS NULL
    AND ${visibleEventPredicate('e')}
  ORDER BY e.date ASC`).all(personId, ...visible) as CalendarEventRow[];

  // Serien-Events separat abfragen — bei der Expansion werden die
  // zugehörigen Ausnahmen berücksichtigt.
  const recurring = db.prepare(`SELECT e.id, e.title, e.date, e.location, e.type, e.description,
    e.recurrence_pattern, e.recurrence_until,
    (SELECT COUNT(*) FROM invitees i WHERE i.event_id = e.id) as participant_count,
    (SELECT i.status FROM invitees i WHERE i.event_id = e.id AND i.person_id = ?) as my_status,
    e.response_deadline
  FROM events e
  WHERE (e.is_archived = 0 OR e.date >= date('now', '-30 days'))
    AND e.recurrence_pattern IS NOT NULL
    AND ${visibleEventPredicate('e')}
  ORDER BY e.date ASC`).all(personId, ...visible) as CalendarEventRow[];

  // Ausnahmen laden — einmal pro Event zusammengefasst.
  const allExceptionRows = db.prepare(`
    SELECT event_id, exception_date, kind, replacement_event_id, note
    FROM recurrence_exceptions
    WHERE event_id IN (${recurring.length > 0 ? recurring.map(e => e.id).join(',') : 'NULL'})
  `).all() as Array<{ event_id: number; exception_date: string; kind: 'cancelled' | 'replaced'; replacement_event_id: number | null; note: string | null }>;
  const exceptionsByEvent = new Map<number, Array<{ exceptionDate: string; kind: 'cancelled' | 'replaced'; replacementEventId: number | null; note: string | null }>>();
  for (const row of allExceptionRows) {
    const list = exceptionsByEvent.get(row.event_id) ?? [];
    list.push({ exceptionDate: row.exception_date, kind: row.kind, replacementEventId: row.replacement_event_id, note: row.note });
    exceptionsByEvent.set(row.event_id, list);
  }

  const enrichedRecurring = recurring.map(e => ({ ...e, exceptions: exceptionsByEvent.get(e.id) ?? [] }));
  res.json({ single: events, recurring: enrichedRecurring });
});

calendarRouter.post('/events', requirePersonAuth, (req, res) => {
  const { title, description, date, location, type, recurrence_pattern } = req.body;

  const personId = (req as any).person?.id ?? null;
  const result = db.prepare(
    `INSERT INTO events (title, description, date, location, type, recurrence_pattern, created_by_person_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(title, description, date, location, type, recurrence_pattern, personId);

  res.json({ id: result.lastInsertRowid, success: true });
});