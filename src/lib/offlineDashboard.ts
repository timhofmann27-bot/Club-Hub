import type { ProfileData, InvitationWithEvent, DatePoll, Penalty } from '../types';
import { removeTeamKeys, teamKey } from './teamSelection';

// v2: Strafen statt Strikes – alte Caches haben eine andere Form.
const CACHE_KEY = 'club-hub-dashboard-cache-v2';

export interface DashboardCacheData {
  savedAt: string;
  user: ProfileData | null;
  invitations: InvitationWithEvent[];
  datePolls: DatePoll[];
  penalties: Penalty[];
}

/**
 * Speichert den letzten erfolgreich geladenen Dashboard-Stand. Wird bei
 * fehlender Verbindung als Fallback angezeigt (stale-while-revalidate),
 * damit unterwegs ohne Empfang kein leeres Dashboard erscheint.
 */
export function saveDashboardCache(data: DashboardCacheData) {
  try {
    localStorage.setItem(teamKey(CACHE_KEY), JSON.stringify(data));
  } catch {
    // Speicher voll oder nicht verfügbar — Cache ist optional.
  }
}

export function loadDashboardCache(): DashboardCacheData | null {
  try {
    const raw = localStorage.getItem(teamKey(CACHE_KEY));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DashboardCacheData;
    if (!parsed || !Array.isArray(parsed.invitations)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearDashboardCache() {
  try {
    removeTeamKeys(CACHE_KEY);
    localStorage.removeItem('club-hub-dashboard-cache-v1'); // Altlast vor Strafen-Umstellung
  } catch {}
}

const ADMIN_CACHE_KEY = 'club-hub-admin-dashboard-cache-v1';

export interface AdminDashboardCacheData {
  savedAt: string;
  aktionen: any[];
  stats: any | null;
  recentResponses: any[];
  suggestions: any[];
}

export function saveAdminDashboardCache(data: AdminDashboardCacheData) {
  try {
    localStorage.setItem(teamKey(ADMIN_CACHE_KEY), JSON.stringify(data));
  } catch {}
}

export function loadAdminDashboardCache(): AdminDashboardCacheData | null {
  try {
    const raw = localStorage.getItem(teamKey(ADMIN_CACHE_KEY));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdminDashboardCacheData;
    if (!parsed || !Array.isArray(parsed.aktionen)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearAdminDashboardCache() {
  try {
    removeTeamKeys(ADMIN_CACHE_KEY);
  } catch {}
}
