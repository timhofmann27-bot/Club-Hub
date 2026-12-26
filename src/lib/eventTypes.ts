import type { StatusTone } from './rsvpStatus.ts';

/**
 * Terminarten (Training, Spiel, Probe …). Jeder Verein wählt seine eigenen:
 * Start mit einer Vorlage, danach frei änderbar unter Einstellungen → Verein.
 * Gespeichert als JSON in system_settings.event_types. Ohne React/DB, damit
 * Server und Client dieselbe Quelle nutzen. Tests: tests/eventTypes.test.ts
 */
export type EventTone = Extract<StatusTone, 'accent' | 'success' | 'warning' | 'danger' | 'info' | 'sport'>;

export interface EventTypeDef {
  key: string;
  label: string;
  tone: EventTone;
  /** false = nicht mehr auswählbar; alte Termine behalten ihren Namen. */
  active: boolean;
}

export interface EventTypeConfig {
  /** false = der Verein hat noch keine Vorlage gewählt. */
  configured: boolean;
  types: EventTypeDef[];
}

export const EVENT_TYPE_KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;
export const MAX_EVENT_TYPES = 40;
export const MAX_LABEL_LENGTH = 30;
/** Immer vorhanden: Standard für neue Termine und Auffangtyp. */
export const DEFAULT_EVENT_TYPE = 'event';

const TONES: EventTone[] = ['success', 'sport', 'warning', 'info', 'danger', 'accent'];

const CATALOG: Record<string, [label: string, tone: EventTone]> = {
  event: ['Termin', 'accent'],
  training: ['Training', 'success'],
  spiel: ['Spiel', 'sport'],
  turnier: ['Turnier', 'warning'],
  trainingslager: ['Trainingslager', 'info'],
  testspiel: ['Testspiel', 'info'],
  wettkampf: ['Wettkampf', 'sport'],
  kurs: ['Kurs', 'info'],
  sport: ['Sport', 'sport'],
  wanderung: ['Wanderung', 'success'],
  tour: ['Tour', 'sport'],
  huette: ['Hüttenwochenende', 'warning'],
  probe: ['Probe', 'success'],
  auftritt: ['Auftritt', 'danger'],
  probenwochenende: ['Probenwochenende', 'warning'],
  uebung: ['Übung', 'success'],
  dienst: ['Dienst', 'danger'],
  lehrgang: ['Lehrgang', 'info'],
  party: ['Party', 'danger'],
  konzert: ['Konzert', 'sport'],
  festival: ['Festival', 'warning'],
  planung: ['Planung', 'info'],
  aufbau: ['Auf- und Abbau', 'success'],
  treffen: ['Treffen', 'success'],
  ausflug: ['Ausflug', 'sport'],
  feier: ['Feier', 'warning'],
  versammlung: ['Versammlung', 'info'],
  arbeitseinsatz: ['Arbeitseinsatz', 'danger'],
  spontan: ['Spontan', 'warning'],
  demo: ['Demo', 'danger'],
};

export interface EventTypePreset { id: string; label: string; hint: string; types: string[] }

export const EVENT_TYPE_PRESETS: EventTypePreset[] = [
  { id: 'fussball', label: 'Fußball', hint: 'Training, Spiel, Turnier', types: ['training', 'spiel', 'testspiel', 'turnier', 'trainingslager', 'versammlung', 'feier'] },
  { id: 'mannschaft', label: 'Anderer Teamsport', hint: 'Handball, Volleyball, Basketball', types: ['training', 'spiel', 'turnier', 'trainingslager', 'versammlung', 'feier'] },
  { id: 'sportverein', label: 'Sportverein', hint: 'Training, Kurse, Wettkämpfe', types: ['training', 'wettkampf', 'kurs', 'versammlung', 'arbeitseinsatz', 'feier'] },
  { id: 'outdoor', label: 'Wandern & Outdoor', hint: 'Wanderungen, Touren, Hütte', types: ['wanderung', 'tour', 'huette', 'arbeitseinsatz', 'treffen'] },
  { id: 'musik', label: 'Musik & Theater', hint: 'Proben und Auftritte', types: ['probe', 'auftritt', 'probenwochenende', 'versammlung', 'feier'] },
  { id: 'hilfe', label: 'Feuerwehr & Ehrenamt', hint: 'Übungen, Dienste, Lehrgänge', types: ['uebung', 'dienst', 'lehrgang', 'versammlung', 'feier'] },
  { id: 'veranstalter', label: 'Veranstaltungen', hint: 'Partys, Konzerte, Aufbau', types: ['party', 'konzert', 'festival', 'planung', 'aufbau'] },
  { id: 'gruppe', label: 'Gruppe & Freundeskreis', hint: 'Treffen, Ausflüge, Feiern', types: ['treffen', 'ausflug', 'feier', 'sport', 'spontan'] },
];

const fromCatalog = (key: string): EventTypeDef => ({ key, label: CATALOG[key][0], tone: CATALOG[key][1], active: true });

export function presetTypes(id: string): EventTypeDef[] {
  const preset = EVENT_TYPE_PRESETS.find((p) => p.id === id);
  return preset ? [...preset.types, DEFAULT_EVENT_TYPE].map(fromCatalog) : [];
}

/** Vorlage dazuladen: Vorhandenes bleibt, fehlende Arten kommen dazu bzw. werden wieder aktiv. */
export function mergeEventTypes(current: EventTypeDef[], added: EventTypeDef[]): EventTypeDef[] {
  const addedKeys = new Set(added.map((t) => t.key));
  const known = new Set(current.map((t) => t.key));
  return [
    ...current.map((t) => (addedKeys.has(t.key) ? { ...t, active: true } : t)),
    ...added.filter((t) => !known.has(t.key)),
  ];
}

export function createCustomType(label: string, current: EventTypeDef[]): EventTypeDef {
  let key: string;
  do key = `eigene-${Math.random().toString(36).slice(2, 10)}`; while (current.some((t) => t.key === key));
  return { key, label: label.trim().slice(0, MAX_LABEL_LENGTH), tone: TONES[current.length % TONES.length], active: true };
}

/** Bis zur ersten Auswahl gilt die neutrale Vorlage „Gruppe“. */
export const defaultEventTypeConfig = (): EventTypeConfig => ({ configured: false, types: presetTypes('gruppe') });

/** Liest gespeicherte Daten tolerant; Unbrauchbares ergibt den Standard. */
export function parseEventTypeConfig(raw: unknown): EventTypeConfig {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { return defaultEventTypeConfig(); }
  }
  if (!Array.isArray(list)) return defaultEventTypeConfig();
  const seen = new Set<string>();
  const types: EventTypeDef[] = [];
  for (const t of list.slice(0, MAX_EVENT_TYPES)) {
    if (!t || typeof t.key !== 'string' || !EVENT_TYPE_KEY.test(t.key) || seen.has(t.key)) continue;
    if (typeof t.label !== 'string' || !t.label.trim() || !TONES.includes(t.tone)) continue;
    seen.add(t.key);
    types.push({ key: t.key, label: t.label.slice(0, MAX_LABEL_LENGTH), tone: t.tone, active: t.key === DEFAULT_EVENT_TYPE || t.active !== false });
  }
  if (types.length === 0) return defaultEventTypeConfig();
  if (!seen.has(DEFAULT_EVENT_TYPE)) types.push(fromCatalog(DEFAULT_EVENT_TYPE));
  return { configured: true, types };
}

/** Anzeige einer Art – auch für abgewählte und ältere Arten. */
export function resolveEventType(types: EventTypeDef[], key: string | null | undefined): EventTypeDef {
  const own = types.find((t) => t.key === key);
  if (own) return own;
  if (key && Object.hasOwn(CATALOG, key)) return { ...fromCatalog(key), active: false };
  return types.find((t) => t.key === DEFAULT_EVENT_TYPE) ?? fromCatalog(DEFAULT_EVENT_TYPE);
}

/** Auswahlliste: aktive Arten, plus die bereits gesetzte (z. B. alter Termin). */
export function selectableEventTypes(types: EventTypeDef[], current?: string | null): EventTypeDef[] {
  const active = types.filter((t) => t.active);
  if (!current || active.some((t) => t.key === current)) return active;
  const resolved = resolveEventType(types, current);
  return resolved.key === current ? [...active, resolved] : active;
}

/** Arten, die für den Erfolg „Sportsfreund“ zählen. */
export const SPORT_TYPE_KEYS = ['sport', 'training', 'spiel', 'testspiel', 'turnier', 'trainingslager', 'wettkampf'];
