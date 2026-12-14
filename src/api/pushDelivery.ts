/**
 * Entscheidet, ob eine Web-Push-Subscription dauerhaft tot ist.
 *
 * Apple liefert 403 BadJwtToken, wenn das VAPID-JWT selbst ungültig ist
 * (Subject .local/localhost, falsche Audience, exp > 1 Tag). Das Abo ist
 * dann noch gültig — löschen würde iOS-Push dauerhaft kaputtmachen.
 * 404/410 und Apples VapidPkHashMismatch heißen: dieses Abo kann mit dem
 * aktuellen Schlüssel nie wieder funktionieren.
 */
export function pushErrorReason(error: { body?: unknown } | null | undefined): string | null {
  const body = error?.body;
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body) as { reason?: unknown };
      return typeof parsed.reason === 'string' ? parsed.reason : null;
    } catch {
      return null;
    }
  }
  if (body && typeof body === 'object' && 'reason' in body) {
    const reason = (body as { reason?: unknown }).reason;
    return typeof reason === 'string' ? reason : null;
  }
  return null;
}

export function isGonePushSubscription(error: { statusCode?: number; body?: unknown } | null | undefined): boolean {
  const status = error?.statusCode;
  if (status === 404 || status === 410) return true;
  if (status === 403 && pushErrorReason(error) === 'VapidPkHashMismatch') return true;
  return false;
}
