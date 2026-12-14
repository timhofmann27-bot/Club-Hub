import { parseISO } from 'date-fns';

export interface TransitLeg {
  mode: 'train' | 'bus' | 'walk' | 'subway' | 'tram' | 'ferry' | 'suburban';
  line?: string;
  departure: string;
  arrival: string;
  duration: number;
}

export interface TransitConnection {
  id: string;
  departure: string;
  arrival: string;
  duration: number;
  transfers: number;
  legs: TransitLeg[];
  price?: string;
}

export interface TransitProvider {
  fetchJourneys(from: string, to: string, when?: string, isArrival?: boolean, signal?: AbortSignal): Promise<TransitConnection[]>;
}

// Mehrere freie HAFAS-Deployments in Prioritätsreihenfolge.
// DB (Deutsche Bahn) ist bundesweit die beste Quelle und wird zuerst versucht,
// fällt aber zeitweise mit 503 aus. VBB/BVG nutzen dasselbe HAFAS-Backend,
// liefern ebenfalls bundesweite Verbindungen und teilen sich dieselben Stations-IDs,
// dienen daher als Fallback. → "Bahn hat Priorität": DB first.
const TRANSIT_HOSTS = [
  'https://v6.db.transport.rest',
  'https://v6.vbb.transport.rest',
  'https://v6.bvg.transport.rest',
];

const locationCache = new Map<string, string>();
const journeyCache = new Map<string, { data: TransitConnection[]; timestamp: number }>();
const CACHE_TTL = 1000 * 60 * 5;

// Circuit-Breaker für den DB-Vorrang: schlägt die DB-Anfrage fehl, wird DB kurz
// übersprungen, damit während eines DB-Ausfalls nicht jede Suche ins Timeout läuft.
const DB_COOLDOWN = 1000 * 60;
let dbUnavailableUntil = 0;

// fetch mit hartem Timeout, kombiniert mit einem optionalen externen Abort-Signal.
// Verhindert, dass ein hängender/überlasteter Host die ganze Suche blockiert.
function fetchWithTimeout(url: string, timeoutMs: number, signal?: AbortSignal): Promise<Response> {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  return fetch(url, { signal: ctrl.signal }).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  });
}

// HAFAS-Produkt → internes Verkehrsmittel. Alle Schienenprodukte (ICE/IC/EC/RE/RB,
// je nach Profil 'express'/'national'/'nationalExpress'/'regional'/'regionalExpress')
// werden als 'train' geführt, damit Bahn-Verbindungen korrekt erkannt, bewertet und
// mit Zug-Icon dargestellt werden.
function normalizeMode(leg: any): TransitLeg['mode'] {
  // Fußweg-/Umstiegs-Legs: je nach HAFAS-Profil als `walking: true` (VBB/BVG) oder
  // `mode: 'walking'` (DB) markiert – beide Varianten abfangen.
  if (leg.walking || leg.mode === 'walking') return 'walk';
  switch (leg.line?.product) {
    case 'nationalExpress':
    case 'national':
    case 'express':
    case 'regionalExpress':
    case 'regional':
      return 'train';
    case 'suburban': return 'suburban';
    case 'subway': return 'subway';
    case 'tram': return 'tram';
    case 'bus': return 'bus';
    case 'ferry': return 'ferry';
    // Unbekanntes Produkt (z. B. 'taxi'/Anruftaxi): konservativ als 'bus' werten,
    // damit es nicht fälschlich den Zuverlässigkeits-Bonus für Schiene erhält.
    default: return 'bus';
  }
}

class HafasProvider implements TransitProvider {
  private readonly coordRegex = /^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/;
  private isCoords(str: string) { return this.coordRegex.test(str); }

  // Löst einen Ortsnamen zu einer (hostübergreifend gültigen) Stations-ID auf.
  // Die ID ist auf allen HAFAS-Hosts identisch, daher alle Hosts parallel anfragen
  // und den schnellsten Treffer nehmen.
  private async resolveStationId(val: string, signal?: AbortSignal): Promise<string | null> {
    if (locationCache.has(val)) return locationCache.get(val)!;
    const tries = TRANSIT_HOSTS.map(host =>
      fetchWithTimeout(`${host}/locations?query=${encodeURIComponent(val)}&results=1`, 8000, signal)
        .then(async res => {
          if (!res.ok) throw new Error(`${host} ${res.status}`);
          const data = await res.json();
          const id = data[0]?.id;
          if (!id) throw new Error(`${host} no location`);
          return id as string;
        })
    );
    try {
      const id = await Promise.any(tries);
      locationCache.set(val, id);
      return id;
    } catch {
      if (!signal?.aborted) console.warn(`Location resolution failed for "${val}"`);
      return null;
    }
  }

  // Letzter Ausweg, falls alle HAFAS-Location-Endpunkte ausfallen: Ortsname → Koordinaten
  // via Open-Meteo (unabhängige Infrastruktur). Die Journeys-API findet daraus die
  // nächstgelegenen Haltestellen.
  private async geocodeToCoords(val: string, signal?: AbortSignal): Promise<{ lat: string; lon: string } | null> {
    try {
      const res = await fetchWithTimeout(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(val)}&count=1&language=de&format=json`,
        8000,
        signal
      );
      if (!res.ok) return null;
      const data = await res.json();
      const r = data.results?.[0];
      if (r) return { lat: String(r.latitude), lon: String(r.longitude) };
    } catch (e) {
      // Nur ein echter Caller-Abbruch beendet die Suche; ein internes Timeout
      // (fetchWithTimeout) fällt durch zu null → Notnagel in applyPlace greift.
      if (signal?.aborted) throw e;
    }
    return null;
  }

  async fetchJourneys(from: string, to: string, when?: string, isArrival?: boolean, signal?: AbortSignal): Promise<TransitConnection[]> {
    const cacheKey = `${from}-${to}-${when ?? 'now'}-${isArrival ? 'arr' : 'dep'}`;
    const cached = journeyCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) return cached.data;

    const params = new URLSearchParams({ results: '4', stopovers: 'false' });
    if (when) params.append(isArrival ? 'arrival' : 'departure', when);

    // Ort → Query-Parameter: Koordinaten direkt, sonst Stations-ID, sonst Geocode-Koordinaten.
    const applyPlace = async (val: string, type: 'from' | 'to') => {
      const setCoords = (lat: string, lon: string) => {
        params.append(`${type}.latitude`, lat);
        params.append(`${type}.longitude`, lon);
        params.append(`${type}.name`, type === 'from' ? 'Start' : 'Ziel');
      };
      if (this.isCoords(val)) {
        const [lat, lon] = val.split(',').map(s => s.trim());
        setCoords(lat, lon);
        return;
      }
      const id = await this.resolveStationId(val, signal);
      if (id) { params.append(type, id); return; }
      const coords = await this.geocodeToCoords(val, signal);
      if (coords) { setCoords(coords.lat, coords.lon); return; }
      params.append(type, val); // Notnagel – Host versucht selbst aufzulösen
    };

    try {
      await Promise.all([applyPlace(from, 'from'), applyPlace(to, 'to')]);
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return [];
    }

    const query = params.toString();
    const requestJourneys = (host: string, timeoutMs: number) =>
      fetchWithTimeout(`${host}/journeys?${query}`, timeoutMs, signal).then(async res => {
        if (!res.ok) throw new Error(`${host} ${res.status}`);
        const data = await res.json();
        if (!data?.journeys?.length) throw new Error(`${host} no journeys`);
        return data;
      });

    const finalize = (data: any): TransitConnection[] => {
      const parsed = this.parseResponse(data);
      journeyCache.set(cacheKey, { data: parsed, timestamp: Date.now() });
      return parsed;
    };

    // DB (Deutsche Bahn) hat Vorrang – einzige Quelle mit Preisinfos – bekommt aber nur
    // ein kurzes Zeitfenster. Antwortet DB nicht rechtzeitig (oder ist down), parallel
    // auf die Fallback-Hosts ausweichen. Der Circuit-Breaker überspringt DB nach einem
    // Fehler für kurze Zeit ganz.
    const [primary, ...fallbacks] = TRANSIT_HOSTS;
    if (Date.now() >= dbUnavailableUntil) {
      try {
        const data = await requestJourneys(primary, 4000);
        dbUnavailableUntil = 0;
        return finalize(data);
      } catch {
        // DB-Fehler oder internes Timeout → weiter zu den Fallbacks.
        // Nur ein echter Caller-Abbruch beendet die Suche.
        if (signal?.aborted) return [];
        dbUnavailableUntil = Date.now() + DB_COOLDOWN;
      }
    }
    try {
      return finalize(await Promise.any(fallbacks.map(h => requestJourneys(h, 12000))));
    } catch {
      if (!signal?.aborted) console.warn('Transit fetch failed on all hosts');
      return [];
    }
  }

  private parseResponse(data: any): TransitConnection[] {
    if (!data?.journeys?.length) return [];
    return data.journeys.map((j: any) => {
      const dep = parseISO(j.legs[0].departure);
      const arr = parseISO(j.legs[j.legs.length - 1].arrival);
      const legs: TransitLeg[] = j.legs.map((l: any) => ({
        mode: normalizeMode(l),
        line: l.line?.name ?? l.line?.label,
        departure: l.departure,
        arrival: l.arrival,
        duration: Math.round(
          (parseISO(l.arrival).getTime() - parseISO(l.departure).getTime()) / 60000
        )
      }));
      // Umstiege = Anzahl Fahr-Legs minus 1; Fußwege/Bahnsteigwechsel zählen nicht.
      const rideLegs = legs.filter(l => l.mode !== 'walk').length;
      return {
        id: j.refreshToken ?? Math.random().toString(36).slice(2),
        departure: j.legs[0].departure,
        arrival: j.legs[j.legs.length - 1].arrival,
        duration: Math.round((arr.getTime() - dep.getTime()) / 60000),
        transfers: Math.max(0, rideLegs - 1),
        legs,
        price: j.price?.amount ? `${j.price.amount} ${j.price.currency}` : undefined
      };
    });
  }
}

const activeProvider: TransitProvider = new HafasProvider();

export async function fetchTransitConnections(
  from: string, to: string, when?: string, isArrival?: boolean, signal?: AbortSignal
): Promise<TransitConnection[]> {
  return activeProvider.fetchJourneys(from, to, when, isArrival, signal);
}
