import type Database from 'better-sqlite3';

/**
 * Strafenkatalog — von Admins gepflegte Vorlagen für Strafen (ohne Punkte).
 * DB wird injiziert (Tests in tests/penaltyCatalog.test.ts).
 */
export interface PenaltyCatalogRow {
  id: number;
  title: string;
  description: string | null;
  in_kind_penalty: string | null;
  amount_cents: number | null;
  is_active: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface PenaltyCatalogInput {
  title: string;
  description: string | null;
  in_kind_penalty: string | null;
  amount_cents: number | null;
  is_active: boolean;
  sort_order: number;
}

export class PenaltyCatalogError extends Error {
  readonly status: 400 | 404;

  constructor(status: 400 | 404, message: string) {
    super(message);
    this.name = 'PenaltyCatalogError';
    this.status = status;
  }
}

const DUPLICATE_TITLE = 'Ein Katalogeintrag mit diesem Titel existiert bereits';
const NOT_FOUND = 'Katalogeintrag nicht gefunden';

function isUniqueViolation(error: unknown): boolean {
  return (error as any)?.code === 'SQLITE_CONSTRAINT_UNIQUE';
}

// Aktive zuerst (für die Admin-Liste), dann Reihenfolge, Titel.
const ORDER_BY = 'ORDER BY is_active DESC, sort_order ASC, title COLLATE NOCASE ASC';

export function listPenaltyCatalog(
  database: Database.Database,
  { includeInactive }: { includeInactive: boolean },
): PenaltyCatalogRow[] {
  const where = includeInactive ? '' : 'WHERE is_active = 1';
  return database
    .prepare(`SELECT id, title, description, in_kind_penalty, amount_cents, is_active, sort_order, created_at, updated_at FROM penalty_catalog ${where} ${ORDER_BY}`)
    .all() as PenaltyCatalogRow[];
}

export function createPenaltyCatalogEntry(database: Database.Database, input: PenaltyCatalogInput): number {
  try {
    const info = database.prepare(`
      INSERT INTO penalty_catalog (title, description, in_kind_penalty, amount_cents, is_active, sort_order)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(input.title, input.description, input.in_kind_penalty, input.amount_cents ?? null, input.is_active ? 1 : 0, input.sort_order);
    return Number(info.lastInsertRowid);
  } catch (error) {
    if (isUniqueViolation(error)) throw new PenaltyCatalogError(400, DUPLICATE_TITLE);
    throw error;
  }
}

export function updatePenaltyCatalogEntry(database: Database.Database, id: number, input: PenaltyCatalogInput): void {
  try {
    const result = database.prepare(`
      UPDATE penalty_catalog
      SET title = ?, description = ?, in_kind_penalty = ?, amount_cents = ?, is_active = ?, sort_order = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(input.title, input.description, input.in_kind_penalty, input.amount_cents ?? null, input.is_active ? 1 : 0, input.sort_order, id);
    if (result.changes === 0) throw new PenaltyCatalogError(404, NOT_FOUND);
  } catch (error) {
    if (isUniqueViolation(error)) throw new PenaltyCatalogError(400, DUPLICATE_TITLE);
    throw error;
  }
}

/** Löscht den Eintrag; vergebene Strafen behalten ihren Snapshot (catalog_id → NULL). */
export function deletePenaltyCatalogEntry(database: Database.Database, id: number): void {
  const result = database.prepare('DELETE FROM penalty_catalog WHERE id = ?').run(id);
  if (result.changes === 0) throw new PenaltyCatalogError(404, NOT_FOUND);
}
