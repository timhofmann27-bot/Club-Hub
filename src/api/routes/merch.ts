import { Router } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { db, requireAuth, requireFullAdmin, requirePersonAuth, logAudit } from '../helpers.ts';
import { sanitizeText } from '../schemas.ts';
import { sendNotificationToPerson } from './push.ts';
import { eventVisibleTo, viewerForAdmin, viewerForPerson, type EventViewer } from '../eventVisibility.ts';
import { detectImageMagic, readBodyAsBuffer } from '../uploads.ts';
import { calcOrder, formatEuro } from '../../lib/merchPricing.ts';
import { normalizePhotoView, MAX_PHOTO_ZOOM } from '../../lib/merchPhoto.ts';

/**
 * JT-Shop mit echten Artikeln (Sticker, Anstecker, T-Shirts …).
 *
 * Ablauf: Mitglieder bestellen verbindlich (optional mit Coins als Rabatt),
 * die Bestellungen sammeln sich offen. Die Verwaltung schließt eine
 * Sammelbestellung ab (Druckliste), meldet „Ware ist da“ mit einer
 * Ausgabe-Aktion und hakt dort „bezahlt“/„abgeholt“ ab. Bezahlt wird bei
 * Abholung – die App wickelt kein Geld ab.
 *
 * Eingehängt unter /api/public/merch (Mitglieder) und /api/admin/merch.
 */
export const merchPublicRouter = Router();
export const merchAdminRouter = Router();
merchAdminRouter.use(requireAuth);
merchAdminRouter.use(requireFullAdmin);

const merchDir = path.join(process.cwd(), 'data', 'merch');
if (!fs.existsSync(merchDir)) fs.mkdirSync(merchDir, { recursive: true });

const IMAGE_FILE_RE = /^[a-z0-9-]+\.(jpg|png|gif|webp)$/;

type ProductRow = {
  id: number; name: string; description: string | null; price_cents: number;
  image_file: string | null; sizes: string | null; is_active: number; sort_order: number; created_at: string;
};

export const MAX_PRODUCT_IMAGES = 4;
const imageUrl = (file: string) => `/api/public/merch/images/${file}`;

function productImages(productId: number) {
  return (db.prepare('SELECT id, file, fit, pos_x, pos_y, zoom FROM merch_product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC').all(productId) as { id: number; file: string; fit: string; pos_x: number; pos_y: number; zoom: number }[])
    .map((i) => ({ id: i.id, url: imageUrl(i.file), view: normalizePhotoView(i) }));
}

/** Hauptfoto-Spiegel in merch_products.image_file nachziehen. */
function syncMainImage(productId: number) {
  const first = db.prepare('SELECT file FROM merch_product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC LIMIT 1').get(productId) as { file: string } | undefined;
  db.prepare('UPDATE merch_products SET image_file = ? WHERE id = ?').run(first?.file ?? null, productId);
}

function mapProduct(p: ProductRow) {
  let sizes: string[] = [];
  try { sizes = p.sizes ? JSON.parse(p.sizes) : []; } catch { sizes = []; }
  const images = productImages(p.id);
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    price_cents: p.price_cents,
    image_url: images[0]?.url ?? (p.image_file ? imageUrl(p.image_file) : null),
    images,
    image_view: images[0]?.view ?? null,
    sizes: Array.isArray(sizes) ? sizes : [],
    is_active: !!p.is_active,
    sort_order: p.sort_order,
  };
}

export function getMerchSettings() {
  const rows = db.prepare("SELECT key, value FROM system_settings WHERE key LIKE 'merch_%'").all() as { key: string; value: string }[];
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    coin_rate: Math.max(1, parseInt(map.merch_coin_rate ?? '100', 10) || 100),
    coin_max_percent: Math.min(100, Math.max(0, parseInt(map.merch_coin_max_percent ?? '50', 10) || 0)),
    payment_hint: map.merch_payment_hint ?? '',
  };
}

/** Ausgabe-Aktion nur zeigen, wenn der Betrachter sie sehen darf. */
function redactPickup(order: any, viewer: EventViewer) {
  if (!order.pickup_event_id || eventVisibleTo(db, order.pickup_event_id, viewer)) return order;
  return { ...order, pickup_event_id: null, pickup_event_title: null, pickup_event_date: null };
}

/** Bestellungen inkl. Positionen, Person und Ausgabe-Aktion laden. */
function loadOrders(where: string, params: unknown[], viewer: EventViewer) {
  const orders = db.prepare(`
    SELECT o.*, p.name AS person_name, b.pickup_event_id, b.ready_at,
      e.title AS pickup_event_title, e.date AS pickup_event_date
    FROM merch_orders o
    JOIN persons p ON p.id = o.person_id
    LEFT JOIN merch_batches b ON b.id = o.batch_id
    LEFT JOIN events e ON e.id = b.pickup_event_id
    WHERE ${where}
    ORDER BY o.created_at DESC, o.id DESC
  `).all(...params) as any[];
  if (orders.length === 0) return [];
  const ids = orders.map((o) => o.id);
  const items = db.prepare(`
    SELECT order_id, product_id, name_snapshot, size, qty, unit_price_cents
    FROM merch_order_items WHERE order_id IN (${ids.map(() => '?').join(',')}) ORDER BY id
  `).all(...ids) as any[];
  return orders.map((o) => redactPickup({
    ...o,
    paid: !!o.paid,
    items: items.filter((i) => i.order_id === o.id),
  }, viewer));
}

// ════════════════════════════ Mitglieder ════════════════════════════

merchPublicRouter.get('/', requirePersonAuth, (req: any, res) => {
  const products = db.prepare(
    'SELECT * FROM merch_products WHERE is_active = 1 ORDER BY sort_order ASC, id ASC',
  ).all() as ProductRow[];
  const person = db.prepare('SELECT jaeger_coins FROM persons WHERE id = ?').get(req.person.id) as { jaeger_coins: number } | undefined;
  res.json({
    products: products.map(mapProduct),
    coins: person?.jaeger_coins ?? 0,
    ...getMerchSettings(),
  });
});

merchPublicRouter.get('/images/:file', requirePersonAuth, (req, res) => {
  const file = String(req.params.file);
  if (!IMAGE_FILE_RE.test(file)) return res.status(400).send('Ungültiger Dateiname');
  const full = path.join(merchDir, file);
  if (!path.resolve(full).startsWith(path.resolve(merchDir) + path.sep) || !fs.existsSync(full)) {
    return res.status(404).send('Nicht gefunden');
  }
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(path.resolve(full));
});

const orderSchema = z.object({
  items: z.array(z.object({
    product_id: z.number().int().positive(),
    size: z.string().max(12).nullable().optional(),
    qty: z.number().int().min(1, 'Mindestens 1 Stück').max(20, 'Höchstens 20 Stück pro Artikel'),
  })).min(1, 'Der Warenkorb ist leer').max(30),
  coins: z.number().int().min(0).max(1_000_000).default(0),
  note: z.string().max(500).transform(sanitizeText).optional().nullable(),
});

merchPublicRouter.post('/orders', requirePersonAuth, (req: any, res) => {
  try {
    const { items, coins, note } = orderSchema.parse(req.body);
    const personId = req.person.id as number;
    const settings = getMerchSettings();

    const result = db.transaction(() => {
      // Preise und Größen ausschließlich aus der Datenbank
      const lines = items.map((it) => {
        const p = db.prepare('SELECT * FROM merch_products WHERE id = ? AND is_active = 1').get(it.product_id) as ProductRow | undefined;
        if (!p) throw new Error('Ein Artikel ist nicht mehr verfügbar.');
        const sizes = mapProduct(p).sizes;
        const size = it.size?.trim() || null;
        if (sizes.length > 0 && (!size || !sizes.includes(size))) throw new Error(`Bitte eine Größe für „${p.name}“ wählen.`);
        if (sizes.length === 0 && size) throw new Error(`„${p.name}“ gibt es nicht in Größen.`);
        return { product: p, size, qty: it.qty, unit_price_cents: p.price_cents };
      });

      const person = db.prepare('SELECT jaeger_coins FROM persons WHERE id = ?').get(personId) as { jaeger_coins: number } | undefined;
      if (!person) throw new Error('Person nicht gefunden.');
      const calc = calcOrder(lines, coins, person.jaeger_coins ?? 0, settings.coin_rate, settings.coin_max_percent);

      if (calc.coins_used > 0) {
        const upd = db.prepare('UPDATE persons SET jaeger_coins = jaeger_coins - ? WHERE id = ? AND jaeger_coins >= ?')
          .run(calc.coins_used, personId, calc.coins_used);
        if (upd.changes === 0) throw new Error('Nicht genug Coins.');
      }

      const order = db.prepare(`
        INSERT INTO merch_orders (person_id, status, subtotal_cents, coins_used, discount_cents, total_cents, note)
        VALUES (?, 'open', ?, ?, ?, ?, ?)
      `).run(personId, calc.subtotal_cents, calc.coins_used, calc.discount_cents, calc.total_cents, note || null);
      const orderId = Number(order.lastInsertRowid);

      const insItem = db.prepare(`
        INSERT INTO merch_order_items (order_id, product_id, name_snapshot, size, qty, unit_price_cents)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const l of lines) insItem.run(orderId, l.product.id, l.product.name, l.size, l.qty, l.unit_price_cents);

      if (calc.coins_used > 0) {
        const bal = (db.prepare('SELECT jaeger_coins FROM persons WHERE id = ?').get(personId) as { jaeger_coins: number }).jaeger_coins;
        db.prepare(`
          INSERT INTO coin_transactions (person_id, amount, kind, ref_item_id, balance_after, note)
          VALUES (?, ?, 'spend_merch', ?, ?, ?)
        `).run(personId, -calc.coins_used, `merch-order:${orderId}`, bal, `JT-Shop Bestellung #${orderId}`);
      }

      const personName = (db.prepare('SELECT name FROM persons WHERE id = ?').get(personId) as { name: string }).name;
      db.prepare(`INSERT INTO notifications (user_type, title, message, link) VALUES ('admin', 'Neue Shop-Bestellung', ?, '/shop?tab=bestellungen')`)
        .run(`${personName} hat für ${formatEuro(calc.total_cents)} bestellt (#${orderId}).`);

      return { orderId, ...calc };
    })();

    logAudit('person', req.person.id, 'MERCH_ORDER_CREATED', { order_id: result.orderId, total_cents: result.total_cents, coins_used: result.coins_used }, req.ip);
    const { orderId, ...calc } = result;
    res.json({ success: true, order_id: orderId, ...calc });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || e.message || 'Bestellung fehlgeschlagen' });
  }
});

merchPublicRouter.get('/orders', requirePersonAuth, (req: any, res) => {
  res.json(loadOrders('o.person_id = ?', [req.person.id], viewerForPerson(db, req.person.id)));
});

// ════════════════════════════ Verwaltung ════════════════════════════

const sizesSchema = z.array(z.string().trim().min(1).max(12).transform(sanitizeText)).max(15).default([]);
const productSchema = z.object({
  name: z.string().trim().min(1, 'Name fehlt').max(100).transform(sanitizeText),
  description: z.string().max(1000).transform(sanitizeText).optional().nullable(),
  price_cents: z.number().int().min(0).max(100_000),
  sizes: sizesSchema,
  is_active: z.boolean().default(true),
  sort_order: z.number().int().min(0).max(10_000).optional(),
});

merchAdminRouter.get('/products', (_req, res) => {
  const rows = db.prepare('SELECT * FROM merch_products ORDER BY is_active DESC, sort_order ASC, id ASC').all() as ProductRow[];
  res.json(rows.map(mapProduct));
});

merchAdminRouter.post('/products', (req: any, res) => {
  try {
    const p = productSchema.parse(req.body);
    const sort = p.sort_order ?? ((db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM merch_products').get() as { n: number }).n);
    const info = db.prepare(`
      INSERT INTO merch_products (name, description, price_cents, sizes, is_active, sort_order)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(p.name, p.description || null, p.price_cents, JSON.stringify([...new Set(p.sizes)]), p.is_active ? 1 : 0, sort);
    logAudit('admin', req.admin?.id ?? null, 'MERCH_PRODUCT_CREATED', { id: info.lastInsertRowid, name: p.name }, req.ip);
    res.json({ success: true, id: Number(info.lastInsertRowid) });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

merchAdminRouter.put('/products/:id', (req: any, res) => {
  try {
    // Teil-Updates erlaubt (z. B. nur der Preis aus „Preis ändern“):
    // nicht gesendete Felder bleiben unverändert.
    const existing = db.prepare('SELECT * FROM merch_products WHERE id = ?').get(req.params.id) as ProductRow | undefined;
    if (!existing) return res.status(404).json({ error: 'Artikel nicht gefunden' });
    const cur = mapProduct(existing);
    const p = productSchema.parse({
      name: cur.name,
      description: cur.description,
      price_cents: cur.price_cents,
      sizes: cur.sizes,
      is_active: cur.is_active,
      sort_order: cur.sort_order,
      ...req.body,
    });
    db.prepare(`
      UPDATE merch_products SET name = ?, description = ?, price_cents = ?, sizes = ?, is_active = ?, sort_order = ? WHERE id = ?
    `).run(p.name, p.description || null, p.price_cents, JSON.stringify([...new Set(p.sizes)]), p.is_active ? 1 : 0, p.sort_order ?? existing.sort_order, req.params.id);
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

/** „Löschen“ = deaktivieren; Bestellungen behalten ihren Namens-Snapshot. */
merchAdminRouter.delete('/products/:id', (req: any, res) => {
  db.prepare('UPDATE merch_products SET is_active = 0 WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

/** Foto hinzufügen (max. 4). Der Client verkleinert vorher (compressImage). */
merchAdminRouter.post('/products/:id/images', async (req: any, res) => {
  try {
    const productId = Number(req.params.id);
    const product = db.prepare('SELECT id FROM merch_products WHERE id = ?').get(productId);
    if (!product) return res.status(404).json({ error: 'Artikel nicht gefunden' });
    const count = (db.prepare('SELECT COUNT(*) AS n FROM merch_product_images WHERE product_id = ?').get(productId) as { n: number }).n;
    if (count >= MAX_PRODUCT_IMAGES) return res.status(400).json({ error: `Höchstens ${MAX_PRODUCT_IMAGES} Fotos pro Artikel.` });
    let buffer: Buffer;
    try {
      buffer = await readBodyAsBuffer(req, 5 * 1024 * 1024);
    } catch (err: any) {
      if (err.message === 'Limit exceeded') return res.status(413).json({ error: 'Bild ist zu groß (max. 5 MB).' });
      throw err;
    }
    const detected = detectImageMagic(buffer.subarray(0, 12));
    if (!detected) return res.status(400).json({ error: 'Datei ist kein gültiges Bild (JPG, PNG, GIF oder WebP).' });
    const filename = `p${productId}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${detected.ext}`;
    fs.writeFileSync(path.join(merchDir, filename), buffer);
    const maxSort = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM merch_product_images WHERE product_id = ?').get(productId) as { m: number }).m;
    db.prepare('INSERT INTO merch_product_images (product_id, file, sort_order) VALUES (?, ?, ?)').run(productId, filename, maxSort + 1);
    syncMainImage(productId);
    res.json({ success: true, images: productImages(productId) });
  } catch {
    res.status(500).json({ error: 'Foto-Upload fehlgeschlagen' });
  }
});

merchAdminRouter.delete('/products/:id/images/:imageId', (req, res) => {
  const productId = Number(req.params.id);
  const img = db.prepare('SELECT file FROM merch_product_images WHERE id = ? AND product_id = ?').get(req.params.imageId, productId) as { file: string } | undefined;
  if (!img) return res.status(404).json({ error: 'Foto nicht gefunden' });
  db.prepare('DELETE FROM merch_product_images WHERE id = ?').run(req.params.imageId);
  if (IMAGE_FILE_RE.test(img.file)) fs.rm(path.join(merchDir, img.file), { force: true }, () => {});
  syncMainImage(productId);
  res.json({ success: true, images: productImages(productId) });
});

/** Foto an den Anfang setzen (= Hauptfoto in Karte und Warenkorb). */
merchAdminRouter.post('/products/:id/images/:imageId/main', (req, res) => {
  const productId = Number(req.params.id);
  const exists = db.prepare('SELECT 1 FROM merch_product_images WHERE id = ? AND product_id = ?').get(req.params.imageId, productId);
  if (!exists) return res.status(404).json({ error: 'Foto nicht gefunden' });
  db.transaction(() => {
    const ids = (db.prepare('SELECT id FROM merch_product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC').all(productId) as { id: number }[])
      .map((r) => r.id).filter((id) => id !== Number(req.params.imageId));
    const upd = db.prepare('UPDATE merch_product_images SET sort_order = ? WHERE id = ?');
    upd.run(0, Number(req.params.imageId));
    ids.forEach((id, i) => upd.run(i + 1, id));
  })();
  syncMainImage(productId);
  res.json({ success: true, images: productImages(productId) });
});

/** Darstellung eines Fotos: ganz zeigen oder Ausschnitt (Position/Zoom). */
const photoViewSchema = z.object({
  fit: z.enum(['contain', 'cover']),
  pos_x: z.number().min(0).max(100).default(50),
  pos_y: z.number().min(0).max(100).default(50),
  zoom: z.number().min(1).max(MAX_PHOTO_ZOOM).default(1),
});

merchAdminRouter.put('/products/:id/images/:imageId/view', (req, res) => {
  const productId = Number(req.params.id);
  const parsed = photoViewSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Ungültige Foto-Einstellung' });
  const exists = db.prepare('SELECT 1 FROM merch_product_images WHERE id = ? AND product_id = ?').get(req.params.imageId, productId);
  if (!exists) return res.status(404).json({ error: 'Foto nicht gefunden' });
  const v = normalizePhotoView(parsed.data);
  db.prepare('UPDATE merch_product_images SET fit = ?, pos_x = ?, pos_y = ?, zoom = ? WHERE id = ?').run(v.fit, v.pos_x, v.pos_y, v.zoom, Number(req.params.imageId));
  res.json({ success: true, images: productImages(productId) });
});

const STATUSES = ['open', 'ordered', 'ready', 'picked_up', 'cancelled'] as const;

merchAdminRouter.get('/orders', (req: any, res) => {
  const viewer = viewerForAdmin(db, req.admin.id);
  const status = String(req.query.status ?? '');
  if (status && (STATUSES as readonly string[]).includes(status)) {
    return res.json(loadOrders('o.status = ?', [status], viewer));
  }
  res.json(loadOrders('1 = 1', [], viewer));
});

/** Druckliste: Summen je Artikel und Größe aller offenen Bestellungen. */
merchAdminRouter.get('/print-list', (_req, res) => {
  const rows = db.prepare(`
    SELECT i.name_snapshot AS name, i.size, SUM(i.qty) AS qty
    FROM merch_order_items i JOIN merch_orders o ON o.id = i.order_id
    WHERE o.status = 'open'
    GROUP BY i.name_snapshot, i.size
    ORDER BY i.name_snapshot, i.size
  `).all();
  const totals = db.prepare(`
    SELECT COUNT(*) AS orders, COALESCE(SUM(total_cents), 0) AS total_cents FROM merch_orders WHERE status = 'open'
  `).get();
  res.json({ rows, ...(totals as object) });
});

merchAdminRouter.get('/batches', (req: any, res) => {
  const viewer = viewerForAdmin(db, req.admin.id);
  const rows = db.prepare(`
    SELECT b.*, e.title AS pickup_event_title, e.date AS pickup_event_date,
      (SELECT COUNT(*) FROM merch_orders o WHERE o.batch_id = b.id AND o.status != 'cancelled') AS order_count,
      (SELECT COUNT(*) FROM merch_orders o WHERE o.batch_id = b.id AND o.status = 'picked_up') AS picked_up_count
    FROM merch_batches b LEFT JOIN events e ON e.id = b.pickup_event_id
    ORDER BY b.created_at DESC, b.id DESC
  `).all() as any[];
  res.json(rows.map((row) => (
    !row.pickup_event_id || eventVisibleTo(db, row.pickup_event_id, viewer)
      ? row
      : { ...row, pickup_event_id: null, pickup_event_title: null, pickup_event_date: null }
  )));
});

/** Sammelbestellung abschließen: alle offenen Bestellungen → „Bestellt“. */
merchAdminRouter.post('/batches', (req: any, res) => {
  const result = db.transaction(() => {
    const open = (db.prepare("SELECT COUNT(*) AS n FROM merch_orders WHERE status = 'open'").get() as { n: number }).n;
    if (open === 0) return null;
    const b = db.prepare('INSERT INTO merch_batches (closed_at, note) VALUES (CURRENT_TIMESTAMP, ?)').run(
      typeof req.body?.note === 'string' ? sanitizeText(req.body.note).slice(0, 300) : null,
    );
    const batchId = Number(b.lastInsertRowid);
    db.prepare("UPDATE merch_orders SET status = 'ordered', batch_id = ? WHERE status = 'open'").run(batchId);
    return { batchId, count: open };
  })();
  if (!result) return res.status(400).json({ error: 'Keine offenen Bestellungen.' });
  logAudit('admin', req.admin?.id ?? null, 'MERCH_BATCH_CLOSED', result, req.ip);
  res.json({ success: true, batch_id: result.batchId, count: result.count });
});

/** Ware ist da: Ausgabe-Aktion festlegen und alle Betroffenen benachrichtigen. */
merchAdminRouter.post('/batches/:id/ready', (req: any, res) => {
  try {
    const { pickup_event_id } = z.object({ pickup_event_id: z.number().int().positive() }).parse(req.body);
    const batch = db.prepare('SELECT id FROM merch_batches WHERE id = ?').get(req.params.id);
    if (!batch) return res.status(404).json({ error: 'Sammelbestellung nicht gefunden' });
    const event = db.prepare('SELECT id, title, date FROM events WHERE id = ?').get(pickup_event_id) as { id: number; title: string; date: string } | undefined;
    if (!event || !req.admin?.id || !eventVisibleTo(db, event.id, viewerForAdmin(db, req.admin.id))) return res.status(404).json({ error: 'Aktion nicht gefunden' });

    const orders = db.transaction(() => {
      db.prepare('UPDATE merch_batches SET pickup_event_id = ?, ready_at = CURRENT_TIMESTAMP WHERE id = ?').run(event.id, req.params.id);
      db.prepare("UPDATE merch_orders SET status = 'ready' WHERE batch_id = ? AND status IN ('ordered', 'ready')").run(req.params.id);
      return db.prepare("SELECT id, person_id, total_cents, paid FROM merch_orders WHERE batch_id = ? AND status = 'ready'").all(req.params.id) as { id: number; person_id: number; total_cents: number; paid: number }[];
    })();

    const when = new Date(event.date).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
    const notif = db.prepare("INSERT INTO notifications (user_type, user_id, title, message, link) VALUES ('person', ?, ?, ?, '/shop')");
    for (const o of orders) {
      const pay = o.paid || o.total_cents === 0 ? 'bereits bezahlt' : `zu zahlen: ${formatEuro(o.total_cents)}`;
      const canSee = eventVisibleTo(db, event.id, viewerForPerson(db, o.person_id));
      const body = canSee
        ? `Deine JT-Bestellung liegt bei „${event.title}“ (${when}) zur Abholung bereit – ${pay}.`
        : `Deine JT-Bestellung liegt zur Abholung bereit – ${pay}.`;
      notif.run(o.person_id, 'Bestellung abholbereit', body);
      sendNotificationToPerson(o.person_id, { title: 'Bestellung abholbereit', body, url: '/shop' }).catch(console.error);
    }
    logAudit('admin', req.admin?.id ?? null, 'MERCH_BATCH_READY', { batch_id: Number(req.params.id), event_id: event.id, orders: orders.length }, req.ip);
    res.json({ success: true, notified: orders.length });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

merchAdminRouter.put('/orders/:id', (req: any, res) => {
  try {
    const body = z.object({
      paid: z.boolean().optional(),
      picked_up: z.boolean().optional(),
      admin_note: z.string().max(500).transform(sanitizeText).optional().nullable(),
    }).parse(req.body);
    const order = db.prepare('SELECT status FROM merch_orders WHERE id = ?').get(req.params.id) as { status: string } | undefined;
    if (!order) return res.status(404).json({ error: 'Bestellung nicht gefunden' });
    if (order.status === 'cancelled') return res.status(400).json({ error: 'Bestellung ist storniert' });

    if (body.paid !== undefined) {
      db.prepare(`UPDATE merch_orders SET paid = ?, paid_at = ${body.paid ? 'CURRENT_TIMESTAMP' : 'NULL'} WHERE id = ?`).run(body.paid ? 1 : 0, req.params.id);
    }
    if (body.picked_up !== undefined) {
      if (body.picked_up) {
        db.prepare("UPDATE merch_orders SET status = 'picked_up', picked_up_at = CURRENT_TIMESTAMP WHERE id = ?").run(req.params.id);
      } else if (order.status === 'picked_up') {
        db.prepare("UPDATE merch_orders SET status = 'ready', picked_up_at = NULL WHERE id = ?").run(req.params.id);
      }
    }
    if (body.admin_note !== undefined) {
      db.prepare('UPDATE merch_orders SET admin_note = ? WHERE id = ?').run(body.admin_note || null, req.params.id);
    }
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

/** Stornieren (nur Verwaltung): eingesetzte Coins gehen zurück. */
merchAdminRouter.post('/orders/:id/cancel', (req: any, res) => {
  const result = db.transaction(() => {
    const o = db.prepare('SELECT id, person_id, status, coins_used FROM merch_orders WHERE id = ?').get(req.params.id) as
      { id: number; person_id: number; status: string; coins_used: number } | undefined;
    if (!o) return { error: 'Bestellung nicht gefunden', status: 404 };
    if (o.status === 'cancelled') return { error: 'Bestellung ist bereits storniert', status: 400 };
    if (o.status === 'picked_up') return { error: 'Abgeholte Bestellungen können nicht storniert werden', status: 400 };
    db.prepare("UPDATE merch_orders SET status = 'cancelled' WHERE id = ?").run(o.id);
    if (o.coins_used > 0) {
      db.prepare('UPDATE persons SET jaeger_coins = jaeger_coins + ? WHERE id = ?').run(o.coins_used, o.person_id);
      const bal = (db.prepare('SELECT jaeger_coins FROM persons WHERE id = ?').get(o.person_id) as { jaeger_coins: number }).jaeger_coins;
      db.prepare(`
        INSERT INTO coin_transactions (person_id, amount, kind, ref_item_id, balance_after, note)
        VALUES (?, ?, 'refund_merch', ?, ?, ?)
      `).run(o.person_id, o.coins_used, `merch-order:${o.id}`, bal, `Storno JT-Shop Bestellung #${o.id}`);
    }
    db.prepare("INSERT INTO notifications (user_type, user_id, title, message, link) VALUES ('person', ?, 'Bestellung storniert', ?, '/shop')")
      .run(o.person_id, `Deine JT-Bestellung #${o.id} wurde storniert${o.coins_used > 0 ? ` – ${o.coins_used} Coins sind zurück auf deinem Konto` : ''}.`);
    return { refunded: o.coins_used };
  })();
  if ('error' in result) return res.status(result.status as number).json({ error: result.error });
  logAudit('admin', req.admin?.id ?? null, 'MERCH_ORDER_CANCELLED', { order_id: Number(req.params.id), refunded: result.refunded }, req.ip);
  res.json({ success: true, refunded_coins: result.refunded });
});

/** Abholliste für eine Aktion (Panel auf der Aktionsseite der Verwaltung). */
merchAdminRouter.get('/pickups', (req: any, res) => {
  const eventId = Number(req.query.event_id);
  if (!Number.isInteger(eventId) || eventId <= 0) return res.status(400).json({ error: 'event_id fehlt' });
  if (!req.admin?.id || !eventVisibleTo(db, eventId, viewerForAdmin(db, req.admin.id))) {
    return res.status(404).json({ error: 'Aktion nicht gefunden' });
  }
  res.json(loadOrders("b.pickup_event_id = ? AND o.status IN ('ready', 'picked_up')", [eventId], viewerForAdmin(db, req.admin.id)));
});

merchAdminRouter.get('/settings', (_req, res) => {
  res.json(getMerchSettings());
});

merchAdminRouter.put('/settings', (req: any, res) => {
  try {
    const s = z.object({
      coin_rate: z.number().int().min(1).max(100_000),
      coin_max_percent: z.number().int().min(0).max(100),
      payment_hint: z.string().max(500).transform(sanitizeText),
    }).parse(req.body);
    const up = db.prepare('INSERT INTO system_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    db.transaction(() => {
      up.run('merch_coin_rate', String(s.coin_rate));
      up.run('merch_coin_max_percent', String(s.coin_max_percent));
      up.run('merch_payment_hint', s.payment_hint);
    })();
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});
