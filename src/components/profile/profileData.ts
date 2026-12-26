import {
  CheckCircle, Crown, Compass, Trophy, Megaphone, Zap, Sun, Flame, ShieldCheck,
} from 'lucide-react';
import { eventTypeLabel } from '../../lib/eventTypeStyle';
import type { StatusTone } from '../../lib/rsvpStatus';

/** Gemeinsame Typen, Konstanten und Helfer der Profilseite (src/pages/MemberProfile.tsx). */
export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string;
}

// E2: Fortschritt pro Achievement (vom Server, inkl. offener Ziele).
export interface AchievementProgress {
  id: string;
  progress: number;
  target: number;
  earned: boolean;
}

export interface Rank { title: string; color: string; }

export interface Profile {
  id?: number;
  name: string;
  username: string;
  avatar_url: string | null;
  created_at: string | null;
  email?: string;
  achievements?: Achievement[];
  achievementProgress?: AchievementProgress[];
  rank?: Rank;
  coins?: number;
  equipped_title?: string | null;
  equipped_calling_card?: string | null;
  xp?: number;
  sync_token?: string | null;
  dailyCoinsAwarded?: boolean;
  // Nur bei fremden Profilen
  attended_count?: number;
  attended_by_type?: Record<string, number>;
  skill_level?: string;
  bio?: string;
  interests?: string;
}

export const ALL_ACHIEVEMENTS = [
  { id: 'first_step', title: 'Erster Schritt', description: 'An einer Aktion teilgenommen.', icon: CheckCircle },
  { id: 'rsvp_king', title: 'Zusagen-König', description: 'An 5 Aktionen teilgenommen.', icon: Crown },
  { id: 'hiker', title: 'Bergfex', description: 'An 3 Wanderungen teilgenommen.', icon: Compass },
  { id: 'athlete', title: 'Sportsfreund', description: 'An 3 Sportterminen teilgenommen.', icon: Trophy },
  { id: 'activist', title: 'Demokrat', description: 'An 3 Demos teilgenommen.', icon: Megaphone },
  { id: 'spontaneous', title: 'Spontan-Aktivist', description: 'An 3 Spontan-Events teilgenommen.', icon: Zap },
  { id: 'early_bird', title: 'Eisbrecher', description: 'Aktion vor 09:00 Uhr besucht.', icon: Sun },
  { id: 'streak_master', title: 'Dauerbrenner', description: '3er-Zusage-Strähne in Folge.', icon: Flame },
  { id: 'veteran', title: 'Veteranen-Status', description: 'An 10 Aktionen teilgenommen.', icon: ShieldCheck },
];

/** Rang → Sticker-Ton (der Server liefert noch Alt-Klassen in `rank.color`). */
export const RANK_TONE: Record<string, StatusTone> = {
  Rekrut: 'neutral',
  'Gefährte': 'success',
  'GefÃ¤hrte': 'success',
  Veteran: 'warning',
  Kommandant: 'accent',
};

/** Eine Aktion gilt im Profil als relevant, solange sie nicht länger als 4 h vorbei ist. */
export const RELEVANT_WINDOW_MS = 4 * 60 * 60 * 1000;

export type ProfileTab = 'overview' | 'achievements' | 'events' | 'settings';

export async function resizeImageToDataUrl(file: File, maxPx = 320): Promise<string> {
  // Über FileReader (data:-URL) laden – die CSP (img-src) erlaubt kein blob:,
  // daran scheiterte das Hochladen des Profilbilds bisher.
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Bild konnte nicht gelesen werden'));
    reader.readAsDataURL(file);
  });
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const size = Math.min(img.width, img.height, maxPx);
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) { reject(new Error('Canvas not available')); return; }
      const ox = (img.width - size) / 2;
      const oy = (img.height - size) / 2;
      ctx.drawImage(img, ox, oy, size, size, 0, 0, size, size);
      resolve(canvas.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => reject(new Error('Bild konnte nicht geladen werden'));
    img.src = dataUrl;
  });
}

/** Name einer Terminart für Listen */
export const typeName = (type: string) => eventTypeLabel(type);

/** Der Server lässt Erfolge zu ungenutzten Terminarten weg. */
export function visibleAchievements(profile: Profile) {
  const progress = profile.achievementProgress;
  return progress?.length ? ALL_ACHIEVEMENTS.filter((a) => progress.some((p) => p.id === a.id)) : ALL_ACHIEVEMENTS;
}

/** Anzahl erreichter Erfolge (Server-Fortschritt, sonst Liste der Erfolge). */
export function countEarned(profile: Profile): number {
  return ALL_ACHIEVEMENTS.filter((ach) => {
    const prog = profile.achievementProgress?.find((p) => p.id === ach.id);
    return prog ? prog.earned : profile.achievements?.some((a) => a.id === ach.id);
  }).length;
}

/** PUT /api/public/profile – nicht gesendete Felder bleiben serverseitig unverändert. */
export async function putProfile(payload: Record<string, unknown>) {
  const csrfToken = document.cookie
    .split('; ')
    .find((row) => row.startsWith('csrf_token='))
    ?.split('=')[1] || '';
  const res = await fetch('/api/public/profile', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Fehler');
  return data;
}
