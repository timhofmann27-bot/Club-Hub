import type { Database } from 'better-sqlite3';
import { parseEventTypeConfig, type EventTypeConfig, type EventTypeDef } from '../lib/eventTypes.ts';

const KEY = 'event_types';

export function readEventTypes(db: Database): EventTypeConfig {
  const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  return parseEventTypeConfig(row?.value ?? null);
}

export function saveEventTypes(db: Database, types: EventTypeDef[]): EventTypeConfig {
  const config = parseEventTypeConfig(types);
  db.prepare('INSERT INTO system_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(KEY, JSON.stringify(config.types));
  return config;
}
