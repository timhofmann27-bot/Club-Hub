/**
 * Check-in-QR-Payload auswerten (Admin-Scanner `/checkin`).
 *
 * Der QR-Code (Event-QR vom Admin bzw. persönlicher Einladungslink) kodiert
 * immer die volle URL `<origin>/checkin/<eventId>?token=<token>&team=<team>`. Kamera-Scan
 * und manuelles Eingabefeld laufen beide über diese Funktion — gleiche
 * Validierung, gleiche Fehlermeldungen.
 */

export interface CheckinPayload {
  eventId: number;
  token: string;
  /** Team der Aktion; fehlt nur in alten Codes (= erstes Team). */
  team?: string;
}

export function parseCheckinPayload(raw: string): CheckinPayload {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(raw.trim());
  } catch {
    throw new Error('Ungültiges QR-Code Format. Bitte scanne den kompletten Event-Link.');
  }

  // Erwartetes Format: /checkin/123 (ggf. mit Präfix-Pfad davor)
  const pathnameParts = parsedUrl.pathname.split('/');
  const checkinIdx = pathnameParts.findIndex((p) => p === 'checkin');
  const eventIdStr = checkinIdx !== -1 ? pathnameParts[checkinIdx + 1] ?? '' : '';
  const token = parsedUrl.searchParams.get('token') || '';

  if (!eventIdStr || !token) {
    throw new Error('Konnte Event-ID oder Token nicht aus dem Link extrahieren.');
  }

  // Nur rein numerische IDs — der Wert landet im fetch-Pfad und darf dort
  // keine weiteren Segmente (z. B. „..“ oder codierte Slashes) einschleusen.
  if (!/^\d+$/.test(eventIdStr)) {
    throw new Error('Ungültige Event-ID im QR-Code.');
  }

  const team = parsedUrl.searchParams.get('team');
  return { eventId: Number(eventIdStr), token, ...(team && { team }) };
}
