import { useSyncExternalStore } from 'react';
import { parseEventTypeConfig, type EventTypeConfig } from './eventTypes.ts';
import { safeGetItem, safeSetItem } from './storage.ts';
import { readTeam, teamKey } from './teamSelection.ts';

/** Terminarten des Vereins im Browser; die letzte Fassung gilt auch offline. */
const CACHE_KEY = 'club-hub-event-types-v1';

let config: EventTypeConfig | null = null;
/** Team, zu dem `config` gehört – nach einem Teamwechsel neu laden. */
let configTeam: string | null = null;
/** Erst nach einer echten Server-Antwort wissen wir, ob die Einrichtung fehlt. */
let loaded = false;
const listeners = new Set<() => void>();

export function getEventTypeConfig(): EventTypeConfig {
  const team = readTeam();
  if (config && configTeam !== team) {
    config = null;
  }
  config ??= parseEventTypeConfig(typeof localStorage === 'undefined' ? null : safeGetItem(teamKey(CACHE_KEY)));
  configTeam = team;
  return config;
}

export function setEventTypeConfig(next: EventTypeConfig): void {
  config = next;
  configTeam = readTeam();
  loaded = true;
  if (next.configured) safeSetItem(teamKey(CACHE_KEY), JSON.stringify(next.types));
  listeners.forEach((l) => l());
}

export async function loadEventTypes(): Promise<void> {
  try {
    const res = await fetch('/api/public/event-types', { credentials: 'include' });
    if (!res.ok) return;
    const data = await res.json();
    setEventTypeConfig({ ...parseEventTypeConfig(data.types), configured: !!data.configured });
  } catch {
    // Offline: gespeicherte Fassung bleibt.
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function useEventTypes(): EventTypeConfig {
  return useSyncExternalStore(subscribe, getEventTypeConfig);
}

export function useEventTypesLoaded(): boolean {
  return useSyncExternalStore(subscribe, () => loaded);
}
