import type Database from 'better-sqlite3';

/**
 * Eigenes Konto vollständig löschen (DSGVO „Recht auf Löschung“).
 *
 * Entscheidung: Inhalte für andere (Pinnwand-Beiträge, Kommentare,
 * Aktions-Nachrichten, Fotos) bleiben ANONYM stehen, damit Diskussionen
 * lesbar bleiben. Deshalb wird die Person nicht per DELETE entfernt (die
 * Fremdschlüssel würden diese Inhalte mitlöschen), sondern zu einem
 * „Grabstein“: alle persönlichen Felder geleert, Name „Ehemaliges Mitglied“,
 * kein Login mehr möglich, `deleted_at` gesetzt. Alles rein Persönliche
 * (Coins, Käufe, Abmahnungen, Strafen, Push, Passkeys, Benachrichtigungen, Stimmen …)
 * wird gelöscht. Offene Shop-Bestellungen werden storniert.
 *
 * DB injizierbar für Tests (tests/accountDeletion.test.ts).
 */
export const DELETED_NAME = 'Ehemaliges Mitglied';

export class AccountDeletionError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Führt eine Anweisung aus, wenn Tabelle/Spalte existiert (ältere Schemata). */
function run(db: Database.Database, sql: string, ...params: unknown[]): number {
  try {
    return db.prepare(sql).run(...params).changes;
  } catch (e: any) {
    if (/no such table|no such column/i.test(String(e?.message))) return 0;
    throw e;
  }
}

export interface DeletionResult {
  cancelledOrders: number;
  removedAdminAccount: boolean;
}

export function deletePersonAccount(db: Database.Database, personId: number): DeletionResult {
  const person = db.prepare('SELECT id, name, deleted_at FROM persons WHERE id = ?').get(personId) as
    { id: number; name: string; deleted_at?: string | null } | undefined;
  if (!person || person.deleted_at) throw new AccountDeletionError(404, 'Konto nicht gefunden');

  return db.transaction((): DeletionResult => {
    // Admin-Zugang mitlöschen – aber nie den letzten Admin (sonst kommt
    // niemand mehr in die Verwaltung).
    const adminRows = db.prepare('SELECT id FROM admin_users WHERE person_id = ?').all(personId) as { id: number }[];
    if (adminRows.length > 0) {
      const total = (db.prepare('SELECT COUNT(*) AS n FROM admin_users').get() as { n: number }).n;
      if (total - adminRows.length < 1) {
        throw new AccountDeletionError(400, 'Du bist der letzte Admin. Lege zuerst einen weiteren Admin an (Einstellungen → System).');
      }
      for (const a of adminRows) {
        run(db, "DELETE FROM webauthn_credentials WHERE user_type = 'admin' AND user_id = ?", a.id);
        run(db, "DELETE FROM webauthn_challenges WHERE user_type = 'admin' AND user_id = ?", a.id);
        run(db, "DELETE FROM notifications WHERE user_type = 'admin' AND user_id = ?", a.id);
        run(db, 'DELETE FROM admin_users WHERE id = ?', a.id);
      }
    }

    // Offene Shop-Bestellungen stornieren (Bestellung bleibt anonym für die Buchhaltung)
    const openOrders = db.prepare(
      "SELECT id FROM merch_orders WHERE person_id = ? AND status IN ('open', 'ordered', 'ready')",
    ).all(personId) as { id: number }[];
    if (openOrders.length > 0) {
      run(db, "UPDATE merch_orders SET status = 'cancelled', note = NULL WHERE person_id = ? AND status IN ('open', 'ordered', 'ready')", personId);
      run(db,
        "INSERT INTO notifications (user_type, title, message, link) VALUES ('admin', 'Shop-Bestellung storniert', ?, '/shop?tab=bestellungen')",
        `Ein Mitglied hat sein Konto gelöscht – Bestellung ${openOrders.map((o) => `#${o.id}`).join(', ')} wurde storniert.`);
    }
    run(db, 'UPDATE merch_orders SET note = NULL WHERE person_id = ?', personId);

    // Rein persönliche Daten löschen
    for (const sql of [
      'DELETE FROM push_subscriptions WHERE person_id = ?',
      "DELETE FROM webauthn_credentials WHERE user_type = 'person' AND user_id = ?",
      "DELETE FROM webauthn_challenges WHERE user_type = 'person' AND user_id = ?",
      "DELETE FROM notifications WHERE user_type = 'person' AND user_id = ?",
      'DELETE FROM coin_transactions WHERE person_id = ?',
      'DELETE FROM xp_awards WHERE person_id = ?',
      'UPDATE coin_transactions SET ref_person_id = NULL WHERE ref_person_id = ?',
      'DELETE FROM person_purchases WHERE person_id = ?',
      'UPDATE person_purchases SET gift_from_person_id = NULL WHERE gift_from_person_id = ?',
      'DELETE FROM shop_trades WHERE from_person_id = ? OR to_person_id = ?',
      'DELETE FROM strikes WHERE person_id = ?',
      'DELETE FROM penalties WHERE person_id = ?',
      // Bezahltes bleibt ohne Namen stehen, sonst stimmt die Kasse nicht mehr.
      "DELETE FROM due_payments WHERE person_id = ? AND status != 'paid'",
      'DELETE FROM person_roles WHERE person_id = ?',
      'DELETE FROM event_ratings WHERE person_id = ?',
      'DELETE FROM event_suggestions WHERE creator_person_id = ?',
      'DELETE FROM person_group_memberships WHERE person_id = ?',
      'DELETE FROM person_achievements_seen WHERE person_id = ?',
      'DELETE FROM poll_responses WHERE person_id = ?',
      'DELETE FROM date_poll_votes WHERE person_id = ?',
      'DELETE FROM board_post_reactions WHERE person_id = ?',
      'DELETE FROM board_poll_votes WHERE person_id = ?',
      'DELETE FROM carpool_passengers WHERE passenger_person_id = ?',
      'DELETE FROM carpools WHERE driver_person_id = ?',
      'DELETE FROM gear_share WHERE person_id = ?',
      'UPDATE checklists SET claimer_person_id = NULL WHERE claimer_person_id = ?',
    ]) {
      const n = (sql.match(/\?/g) ?? []).length;
      run(db, sql, ...Array(n).fill(personId));
    }

    // Inhalte für andere anonymisieren
    run(db, 'UPDATE board_posts SET author_name = ? WHERE author_person_id = ?', DELETED_NAME, personId);
    run(db, 'UPDATE board_post_comments SET author_name = ? WHERE person_id = ?', DELETED_NAME, personId);
    run(db, 'UPDATE invitees SET name_snapshot = ?, comment = NULL WHERE person_id = ?', DELETED_NAME, personId);

    // Person → Grabstein
    db.prepare(`
      UPDATE persons SET
        name = ?, username = NULL, email = NULL, password_hash = NULL, notes = NULL,
        avatar_url = NULL, google_email = NULL, google_id = NULL,
        coins = 0, xp = 0, last_login_reward_date = NULL,
        equipped_title = NULL, equipped_calling_card = NULL, equipped_theme = NULL,
        equipped_title_item_id = NULL, equipped_calling_card_item_id = NULL, equipped_theme_item_id = NULL,
        shop_goal_item_id = NULL, sync_token = NULL, skill_level = NULL, bio = NULL, interests = NULL,
        dnd_until = NULL, push_prefs = NULL, failed_login_attempts = 0, locked_until = NULL,
        deleted_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(DELETED_NAME, personId);

    return { cancelledOrders: openOrders.length, removedAdminAccount: adminRows.length > 0 };
  })();
}
