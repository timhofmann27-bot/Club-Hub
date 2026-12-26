import { DEFAULT_EVENT_TYPE, EVENT_TYPE_KEY, MAX_EVENT_TYPES, MAX_LABEL_LENGTH } from '../lib/eventTypes.ts';
import { z } from 'zod';
import sanitizeHtml from 'sanitize-html';
import { normalizeLoginIdentifier } from '../lib/authIdentifiers.ts';
import {
  ROUTE_LINK_ERROR,
  ROUTE_LINK_MAX_LENGTH,
  isSafeRouteLink,
  normalizeRouteLink,
} from '../lib/routeLink.ts';
import { getShopTemplate, SHOP_ITEM_TYPES, SHOP_RARITIES } from '../lib/shopCatalog.ts';

export const sanitizeText = (val: string) => sanitizeHtml(val, { allowedTags: [], allowedAttributes: {} });

// Strong password validation: min 12 chars, uppercase, lowercase, number, special char
export const strongPassword = z.string()
  .min(12, 'Passwort muss mindestens 12 Zeichen lang sein')
  .max(100, 'Passwort ist zu lang')
  .regex(/[A-Z]/, 'Passwort muss mindestens einen Großbuchstaben enthalten')
  .regex(/[a-z]/, 'Passwort muss mindestens einen Kleinbuchstaben enthalten')
  .regex(/[0-9]/, 'Passwort muss mindestens eine Zahl enthalten')
  .regex(/[^A-Za-z0-9]/, 'Passwort muss mindestens ein Sonderzeichen enthalten');

/**
 * Routen-Link eines Events (Komoot etc.).
 *
 * Liegt hier und nicht in helpers.ts, weil helpers.ts die DB laedt — so bleibt
 * das Schema in Tests ohne native better-sqlite3-Bindings nutzbar. helpers.ts
 * importiert diese eine Definition, damit es keine zweite Variante gibt.
 */
export const routeLinkSchema = z
  .string()
  .max(ROUTE_LINK_MAX_LENGTH, 'Routen-Link ist zu lang')
  .optional()
  .nullable()
  .transform(normalizeRouteLink)
  .refine(v => v === null || isSafeRouteLink(v), { message: ROUTE_LINK_ERROR });

export const loginSchema = z.object({
  username: z.string().transform(normalizeLoginIdentifier).pipe(z.string().min(1, 'Benutzername ist erforderlich').max(50)),
  password: z.string().min(1).max(100)
});

/** Nur die Form: Abgewählte Arten bleiben an alten Terminen gültig. */
export const eventTypeKeySchema = z.string().regex(EVENT_TYPE_KEY, 'Ungültige Terminart').default(DEFAULT_EVENT_TYPE);

export const eventTypesSchema = z.object({
  types: z.array(z.object({
    key: z.string().regex(EVENT_TYPE_KEY),
    label: z.string().max(MAX_LABEL_LENGTH, 'Name ist zu lang').transform((v) => sanitizeText(v).replace(/&amp;/g, '&')).pipe(z.string().trim().min(1, 'Name fehlt')),
    tone: z.enum(['accent', 'success', 'warning', 'danger', 'info', 'sport']),
    active: z.boolean(),
  })).min(1).max(MAX_EVENT_TYPES, 'Zu viele Terminarten'),
});

export const eventSchema = z.object({
  title: z.string().min(1, 'Titel ist erforderlich').max(100, 'Titel ist zu lang').transform(sanitizeText),
  description: z.string().max(2000, 'Beschreibung ist zu lang').optional().transform(v => v ? sanitizeText(v) : v),
  date: z.string().min(1, 'Datum ist erforderlich'),
  location: z.string().min(1, 'Ort ist erforderlich').max(200, 'Ort ist zu lang').transform(sanitizeText),
  meeting_point: z.string().max(200, 'Treffpunkt ist zu lang').optional().nullable().transform(v => v ? sanitizeText(v) : v),
  response_deadline: z.string().optional().nullable(),
  type: eventTypeKeySchema,
  route_link: routeLinkSchema,
  recurrence_pattern: z.enum(['daily', 'weekly', 'monthly', 'yearly']).nullable().optional(),
  recurrence_until: z.string().nullable().optional(),
  // iCal-Erinnerungen (C2): RFC-5545-TRIGGER-Werte, z. B. ["-PT24H", "-PT2H"].
  // null = Standard (24h + 2h) im iCal-Builder.
  calendar_alarms: z.array(z.string().regex(/^-?PT\d+H(M\d+)?$/, 'Ungültiger Erinnerungs-Wert')).max(4).nullable().optional()
});

export const personSchema = z.object({
   name: z.string().min(1, 'Name ist erforderlich').max(100).transform(sanitizeText),
   username: z.string().transform(v => normalizeLoginIdentifier(sanitizeText(v))).pipe(z.string().max(50)).optional().nullable(),
   email: z.string().email('Ungültige E-Mail Adresse').max(255).optional().nullable().or(z.literal('')),
   notes: z.string().max(1000).optional().nullable().transform(v => v ? sanitizeText(v) : v),
   avatar_url: z.string().url().optional().nullable()
});

export const inviteSchema = z.object({
  person_id: z.number()
});

export const bulkInviteSchema = z.object({
  person_ids: z.array(z.number())
});

const uniquePositiveIds = (fieldLabel: string) => z
  .array(z.number().int().positive())
  .min(1, `${fieldLabel} darf nicht leer sein`)
  .max(500, `Maximal 500 ${fieldLabel.toLowerCase()} pro Anfrage`)
  .transform(ids => [...new Set(ids)]);

/**
 * Stützpunkte verwenden aus Kompatibilitätsgründen weiterhin die
 * bestehenden member_groups-Tabellen und /groups-Routen. Die neuen Schemas
 * benennen dagegen die fachliche Bedeutung, damit neue API-Logik nicht wieder
 * den alten UI-Begriff einführt.
 */
export const supportPointSchema = z.object({
  name: z.string()
    .transform(value => sanitizeText(value).trim())
    .pipe(z.string().min(1, 'Name ist erforderlich').max(100, 'Name ist zu lang')),
  description: z.string()
    .max(500, 'Beschreibung ist zu lang')
    .optional()
    .nullable()
    .transform(value => {
      const sanitized = value ? sanitizeText(value).trim() : '';
      return sanitized || null;
    }),
  color: z.string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Ungültige Farbe')
    .optional()
    .default('#3b82f6'),
});

export const supportPointMembersSchema = z.object({
  person_ids: uniquePositiveIds('Personen-IDs'),
});

export const supportPointInviteSchema = z.object({
  group_ids: uniquePositiveIds('Stützpunkt-IDs'),
});

export const shopItemIdSchema = z.string()
  .trim()
  .min(1, 'Artikel-ID ist erforderlich')
  .max(80, 'Artikel-ID ist zu lang')
  .regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/, 'Artikel-ID darf nur Kleinbuchstaben, Zahlen und Unterstriche enthalten');

export const shopItemSchema = z.object({
  id: shopItemIdSchema,
  type: z.enum(SHOP_ITEM_TYPES),
  name: z.string()
    .transform(value => sanitizeText(value).trim())
    .pipe(z.string().min(1, 'Name ist erforderlich').max(100, 'Name ist zu lang')),
  description: z.string()
    .transform(value => sanitizeText(value).trim())
    .pipe(z.string().min(1, 'Beschreibung ist erforderlich').max(500, 'Beschreibung ist zu lang')),
  cost: z.number().int().min(1, 'Preis muss mindestens 1 Punkt betragen').max(100000, 'Preis ist zu hoch'),
  levelRequired: z.number().int().min(1, 'Level muss mindestens 1 sein').max(100, 'Level ist zu hoch'),
  templateKey: z.string().min(1, 'Darstellung ist erforderlich').max(80),
  sortOrder: z.number().int().min(0).max(100000).optional().default(0),
  isActive: z.boolean().optional().default(true),
  adminOnly: z.boolean().optional().default(false),
  // Seltenheit & Wirtschafts-Flags. Optional beim POST (Heuristik greift),
  // explizit beim PUT.
  rarity: z.enum(SHOP_RARITIES).optional().default('common'),
  resaleValuePercent: z.number().int().min(0).max(100).optional().default(50),
  isTradeable: z.boolean().optional().default(true),
  isGiftable: z.boolean().optional().default(true),
}).superRefine((value, ctx) => {
  if (!getShopTemplate(value.type, value.templateKey)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['templateKey'],
      message: 'Darstellung passt nicht zur Kategorie',
    });
  }
});

export const shopGoalSchema = z.object({
  itemId: shopItemIdSchema.nullable(),
});

export const shopReorderSchema = z.object({
  type: z.enum(SHOP_ITEM_TYPES),
  itemIds: z.array(shopItemIdSchema).min(1, 'Sortierung darf nicht leer sein').max(200),
}).superRefine((value, ctx) => {
  if (new Set(value.itemIds).size !== value.itemIds.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['itemIds'], message: 'Artikel-IDs dürfen nicht doppelt vorkommen' });
  }
});

/** Mindestlänge des Absagegrunds (nach Trim). Mitglieder dürfen nur mit Grund absagen. */
export const DECLINE_REASON_MIN = 3;
export const DECLINE_REASON_REQUIRED_MESSAGE = 'Bitte gib einen Grund für deine Absage an.';

export const respondSchema = z.object({
  // 'pending' = Antwort zurücknehmen (B2-Undo): Status wird auf „offen" gesetzt.
  status: z.enum(['yes', 'no', 'maybe', 'pending']),
  comment: z.string().max(500, 'Anmerkung ist zu lang').optional().nullable().transform(v => v ? sanitizeText(v).trim() : v),
  guests_count: z.number().min(0).max(10).optional().default(0)
}).superRefine((value, ctx) => {
  // Regel: Eine Absage zählt nur mit Grund. Gilt für alle Mitglieder-Wege
  // (App, Dashboard, Profil, Offline-Queue, Push-Action). Admins setzen den
  // Status über eine eigene Route und sind davon ausgenommen.
  if (value.status === 'no' && (!value.comment || value.comment.length < DECLINE_REASON_MIN)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['comment'], message: DECLINE_REASON_REQUIRED_MESSAGE });
  }
});

// Terminabstimmungen erlauben nur eine verbindliche Ja-/Nein-Stimme.
export const datePollVoteSchema = z.object({
  votes: z.array(z.object({
    option_id: z.number().int(),
    vote_status: z.enum(['yes', 'no']),
  })),
});

/** Anmeldename und Passwort des eigenen Kontos. */
export const accountSettingsSchema = z.object({
  username: z.string().transform(v => normalizeLoginIdentifier(sanitizeText(v))).pipe(z.string().min(3, 'Benutzername muss mindestens 3 Zeichen lang sein').max(50)).optional(),
  currentPassword: z.string().max(100).optional(),
  newPassword: strongPassword.optional()
});

export const setupProfileSchema = z.object({
  username: z.string().transform(v => normalizeLoginIdentifier(sanitizeText(v))).pipe(z.string().min(3, 'Benutzername muss mindestens 3 Zeichen lang sein').max(50)),
  password: strongPassword
});

export const profileUpdateSchema = z.object({
  username: z.string().transform(v => normalizeLoginIdentifier(sanitizeText(v))).pipe(z.string().min(3).max(50)).optional().nullable(),
  name: z.string().min(1).max(100).optional().nullable().transform(v => v ? sanitizeText(v) : v),
  avatar_url: z.string().url().optional().nullable(),
  currentPassword: z.string().max(100).optional(),
  newPassword: z.string().min(8, 'Passwort muss mindestens 8 Zeichen lang sein').max(100).optional()
});

export const joinTeamSchema = z.object({
  code: z.string().trim().min(1, 'Code ist erforderlich').max(80),
  name: z.string().max(100).transform((v) => sanitizeText(v).trim()).optional(),
});

/** Ohne Code entsteht nur das Konto, mit Code tritt man gleich bei. */
export const registerWithCodeSchema = joinTeamSchema.extend({
  code: z.string().trim().max(80).optional(),
  username: z.string().transform(v => normalizeLoginIdentifier(sanitizeText(v))).pipe(z.string().min(3, 'Benutzername muss mindestens 3 Zeichen lang sein').max(50)),
  password: z.string().min(8, 'Passwort muss mindestens 8 Zeichen lang sein').max(100)
});

export const registerWithGoogleSchema = registerWithCodeSchema.omit({ password: true });

export const inviteToAllEventsSchema = z.object({
  include_past: z.boolean().optional().default(false),
});

export const invitationStepSchema = z.object({
  name: z.string().min(1).max(100).transform(sanitizeText),
  message: z.string().min(1).max(2000).transform(sanitizeText),
  scheduled_at: z.string().datetime().optional().nullable()
});

export const checklistSchema = z.object({
  item_name: z.string().min(1).max(100).transform(sanitizeText),
  notes: z.string().max(500).optional().nullable().transform(v => v ? sanitizeText(v) : v),
  quantity: z.number().int().min(1).max(999).optional().default(1),
});

export const pollSchema = z.object({
  question: z.string().min(1).max(200).transform(sanitizeText),
  options: z.array(z.string().min(1).max(100).transform(sanitizeText)).min(2).max(10)
});

// Pinnwand-Kategorien (D1): Info, Sport, Demo, Orga, Sonstiges
export const BOARD_CATEGORIES = ['info', 'sport', 'demo', 'orga', 'sonstiges'] as const;
export type BoardCategory = (typeof BOARD_CATEGORIES)[number];

// Pinnwand-Posts (Info/Umfragen) — einheitliche Validierung. Früher lokal
// in member.ts; hier zentral, damit Updates und Member-API dasselbe Schema
// verwenden und Validierungsfehler konsistent gemeldet werden.
export const boardPostSchema = z.object({
  type: z.enum(['info', 'poll']),
  title: z.string().min(1, 'Titel ist erforderlich').max(200, 'Titel ist zu lang').transform(sanitizeText),
  content: z.string().max(2000, 'Inhalt ist zu lang').transform(sanitizeText).optional(),
  options: z.array(z.string().min(1).max(200).transform(sanitizeText)).min(2).max(10).optional(),
  category: z.enum(BOARD_CATEGORIES).nullable().optional(),
});

export const messageSchema = z.object({
  message: z.string().min(1).max(2000).transform(v => sanitizeHtml(v))
});

/** Leere/fehlende optionale Texte → null, sonst bereinigt. */
const optionalCatalogText = (max: number, message: string) =>
  z.string().max(max, message).optional().nullable()
    .transform(v => {
      const clean = v == null ? '' : sanitizeText(v).trim();
      return clean.length > 0 ? clean : null;
    });

export const penaltyCatalogSchema = z.object({
  title: z.string().trim().min(3, 'Titel muss mindestens 3 Zeichen lang sein').max(80, 'Titel ist zu lang (max. 80 Zeichen)').transform(sanitizeText),
  description: optionalCatalogText(500, 'Beschreibung ist zu lang (max. 500 Zeichen)'),
  in_kind_penalty: optionalCatalogText(200, 'Sachstrafe ist zu lang (max. 200 Zeichen)'),
  // Geldstrafe in Cent (1 ct … 1.000 €). Entweder Betrag oder Sachstrafe, nie beides.
  amount_cents: z.number().int('Betrag in Cent angeben').min(1, 'Betrag muss größer als 0 € sein').max(100_000, 'Betrag ist zu hoch (max. 1.000 €)').optional().nullable()
    .transform(v => v ?? null),
  is_active: z.boolean().optional().default(true),
  sort_order: z.number().int().min(0).max(9999).optional().default(0),
}).refine(v => !(v.amount_cents != null && v.in_kind_penalty != null), {
  message: 'Bitte entweder eine Sachstrafe oder einen Geldbetrag angeben, nicht beides',
  path: ['amount_cents'],
});

/** Strafe aus dem Katalog an ausgewählte Mitglieder vergeben. */
export const issuePenaltySchema = z.object({
  catalog_id: z.number().int().positive('Katalogeintrag wählen'),
  person_ids: z.array(z.number().int().positive()).min(1, 'Mindestens ein Mitglied auswählen').max(500, 'Zu viele Mitglieder ausgewählt').transform(ids => [...new Set(ids)]),
  event_id: z.number().int().positive().optional().nullable(),
  note: optionalCatalogText(300, 'Notiz ist zu lang (max. 300 Zeichen)'),
});

export const penaltyStatusSchema = z.object({
  status: z.enum(['open', 'done', 'revoked']),
});

export const duePeopleSchema = issuePenaltySchema.pick({ person_ids: true });

export const dueSchema = duePeopleSchema.extend({
  title: z.string().trim().min(3, 'Titel muss mindestens 3 Zeichen lang sein').max(80, 'Titel ist zu lang (max. 80 Zeichen)').transform(sanitizeText),
  amount_cents: z.number().int('Betrag in Cent angeben').min(1, 'Betrag muss größer als 0 € sein').max(1_000_000, 'Betrag ist zu hoch (max. 10.000 €)'),
  due_date: z.string().date('Ungültiges Datum').nullish().transform((v) => v ?? null),
});

export const dueStatusSchema = z.object({ status: z.enum(['open', 'paid', 'waived']) });
