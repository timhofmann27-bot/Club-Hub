export interface DayWeather {
  temp: number;
  tempMin: number;
  code: number;
  condition: string;
  rainProb: number;
  date: string;
}

export interface WeatherData {
  day1: DayWeather;  // Vortag
  day2: DayWeather;  // Event-Tag
  day3: DayWeather;  // Folgetag
}

export type WeatherCategory =
  | 'clear'
  | 'partly-cloudy'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'shower'
  | 'storm';

const WMO_LABELS: Record<number, string> = {
  0: 'Klarer Himmel',
  1: 'Überwiegend klar',
  2: 'Teils bewölkt',
  3: 'Bedeckt',
  45: 'Nebel',
  48: 'Eisnebel',
  51: 'Leichter Nieselregen',
  53: 'Nieselregen',
  55: 'Starker Nieselregen',
  56: 'Gefrierender Nieselregen',
  57: 'Starker gefrierender Nieselregen',
  61: 'Leichter Regen',
  63: 'Regen',
  65: 'Starker Regen',
  66: 'Gefrierender Regen',
  67: 'Starker gefrierender Regen',
  71: 'Leichter Schneefall',
  73: 'Schneefall',
  75: 'Starker Schneefall',
  77: 'Schneegriesel',
  80: 'Regenschauer',
  81: 'Mäßige Regenschauer',
  82: 'Starke Regenschauer',
  85: 'Leichte Schneeschauer',
  86: 'Starke Schneeschauer',
  95: 'Gewitter',
  96: 'Gewitter mit Hagel',
  99: 'Schweres Gewitter mit Hagel',
};

export function getWeatherLabel(code: number | string): string {
  const n = typeof code === 'string' ? parseInt(code, 10) : code;
  return WMO_LABELS[n] ?? 'Unbekannt';
}

export function getWeatherCategory(code: number): WeatherCategory {
  if (code === 0 || code === 1) return 'clear';
  if (code === 2) return 'partly-cloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if (code >= 61 && code <= 67) return 'rain';
  if (code >= 71 && code <= 77) return 'snow';
  if (code >= 80 && code <= 86) return 'shower';
  if (code >= 95) return 'storm';
  return 'cloudy';
}

export function formatDayLabel(dateStr: string, offset: number): string {
  const d = new Date(dateStr + 'T12:00:00');
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  
  if (diff === -1) return 'Gestern';
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Morgen';
  if (diff === 2) return 'Übermorgen';
  
  const days = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  const dayName = days[d.getDay()];
  return `${dayName} ${d.getDate()}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function getDayStatus(offset: number): string {
  if (offset === 0) return 'Event-Tag';
  if (offset === -1) return 'Vortag';
  return 'Folgetag';
}

export interface GeoResult {
  latitude: number;
  longitude: number;
  population: number;
  name: string;
}

/**
 * Pure, testable geocoder signature. The default implementation hits the
 * Open-Meteo geocoding API; tests inject a stub to avoid network I/O.
 */
export type GeoFetcher = (name: string) => Promise<GeoResult | null>;

/**
 * Build the ordered list of lookup strings to try for a free-form location
 * like "Treffpunkt: Spielplatz hinter REWE, Bernau bei Berlin". The frontend
 * / `fetchWeather` and the Python cronjob /weather-watch both consume this
 * strategy (cron mirrors it in Python).
 *
 * Order:
 *   1. the full input (best case: OpenStreetMap resolves the exact address)
 *   2. last comma/semicolon/slash part (city when input is "Street, City")
 *   3. first comma part (rare, but symmetric fallback)
 *   4. first word
 *   5. last word
 *   6. first 2 words / last 2 words (handles "Bernau bei Berlin" — 3 words)
 *
 * Pure function — no fetch, no I/O, fully testable.
 */
export function buildGeocodeCandidates(location: string): string[] {
  const raw = (location || '').trim();
  if (!raw) return [];

  const parts = raw.split(/[,;/]+/).map((s) => s.trim()).filter(Boolean);
  const words = raw.split(/\s+/).filter(Boolean);

  const candidates: string[] = [
    raw,
    ...(parts.length > 1 ? [parts[parts.length - 1]] : []),
    ...(parts.length > 1 ? [parts[0]] : []),
    ...(words.length > 1 ? [words[0]] : []),
    ...(words.length > 1 ? [words[words.length - 1]] : []),
    ...(words.length > 2 ? [words.slice(0, 2).join(' ')] : []),
    ...(words.length > 2 ? [words.slice(-2).join(' ')] : []),
  ];

  // Dedup case-insensitively; drop anything shorter than 2 chars (Open-Meteo
  // rejects 1-char names and we'd waste a request).
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of candidates) {
    if (c.length < 2) continue;
    const key = c.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

/**
 * Resolve a free-form location to the highest-population match across all
 * candidate lookups. Fetches in parallel; the fetcher is injected so tests
 * don't need the network.
 */
export async function geocodeAndRank(
  location: string,
  fetcher: GeoFetcher
): Promise<GeoResult | null> {
  const candidates = buildGeocodeCandidates(location);
  if (candidates.length === 0) return null;

  const results = (await Promise.all(candidates.map((c) => fetcher(c)))).filter(
    (r): r is GeoResult => r !== null
  );
  if (!results.length) return null;

  results.sort((a, b) => b.population - a.population);
  return results[0];
}

/**
 * Default fetcher — hits the real Open-Meteo geocoding API.
 * `count=1` is fine because we already try multiple candidates in parallel.
 */
async function openMeteoGeocode(name: string): Promise<GeoResult | null> {
  if (!name || name.length < 2) return null;
  try {
    const res = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=de&format=json`
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (data.results?.length) {
      const r = data.results[0];
      return {
        latitude: r.latitude,
        longitude: r.longitude,
        population: r.population ?? 0,
        name: r.name ?? name,
      };
    }
  } catch {}
  return null;
}

/**
 * Resolve a free-form location to lat/lon. Used by `fetchWeather` and
 * the Python cronjob's logic (mirrored in Python at
 * /root/.hermes/bin/weather-watch).
 */
export async function resolveCoords(location: string): Promise<{ latitude: number; longitude: number } | null> {
  const result = await geocodeAndRank(location, openMeteoGeocode);
  if (!result) return null;
  return { latitude: result.latitude, longitude: result.longitude };
}

function parseDay(daily: any, idx: number): DayWeather | null {
  if (idx < 0 || idx >= daily.time.length) return null;
  return {
    temp: Math.round(daily.temperature_2m_max[idx]),
    tempMin: Math.round(daily.temperature_2m_min[idx]),
    code: daily.weathercode[idx],
    condition: getWeatherLabel(daily.weathercode[idx]),
    rainProb: daily.precipitation_probability_max?.[idx] ?? 0,
    date: daily.time[idx],
  };
}

const _cache = new Map<string, WeatherData | null>();

export async function fetchWeather(location: string, date?: string): Promise<WeatherData | null> {
  const dateStr = date ? date.slice(0, 10) : new Date().toISOString().slice(0, 10);
  const cacheKey = `${location}|${dateStr}`;
  if (_cache.has(cacheKey)) return _cache.get(cacheKey)!;

  try {
    const targetDate = new Date(dateStr + 'T12:00:00');
    const now = new Date();
    const daysAhead = Math.ceil((targetDate.getTime() - now.getTime()) / 86400000);

    if (daysAhead > 16) {
      _cache.set(cacheKey, null);
      return null;
    }

    const coords = await resolveCoords(location);
    if (!coords) {
      _cache.set(cacheKey, null);
      return null;
    }
    const { latitude, longitude } = coords;

    // Berechne 3-Tage-Fenster: Vortag, Event-Tag, Folgetag
    const eventDate = new Date(dateStr + 'T12:00:00');
    const prevDate = new Date(eventDate);
    prevDate.setDate(prevDate.getDate() - 1);
    const nextDate = new Date(eventDate);
    nextDate.setDate(nextDate.getDate() + 1);

    const startDate = prevDate.toISOString().slice(0, 10);
    const endDate = nextDate.toISOString().slice(0, 10);

    const wxRes = await fetch(
      `https://api.open-meteo.com/v1/forecast` +
      `?latitude=${latitude}&longitude=${longitude}` +
      `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weathercode` +
      `&timezone=Europe%2FBerlin` +
      `&start_date=${startDate}&end_date=${endDate}`
    );
    if (!wxRes.ok) throw new Error('Forecast fetch failed');
    const wxData = await wxRes.json();

    const daily = wxData.daily;
    if (!daily?.time?.length) {
      _cache.set(cacheKey, null);
      return null;
    }

    // Finde Index für jeden Tag
    const day1Idx = daily.time.indexOf(startDate);
    const day2Idx = daily.time.indexOf(dateStr);
    const day3Idx = daily.time.indexOf(endDate);

    const day1 = parseDay(daily, day1Idx);
    const day2 = parseDay(daily, day2Idx);
    const day3 = parseDay(daily, day3Idx);

    if (!day2) {
      _cache.set(cacheKey, null);
      return null;
    }

    const result: WeatherData = {
      day1: day1 || { ...day2, condition: 'Keine Daten', date: startDate },
      day2,
      day3: day3 || { ...day2, condition: 'Keine Daten', date: endDate },
    };
    _cache.set(cacheKey, result);
    return result;
  } catch (e) {
    console.warn('[weather] fetch error:', e);
    _cache.set(cacheKey, null);
    return null;
  }
}
