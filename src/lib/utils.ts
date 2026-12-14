import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * tailwind-merge muss die eigenen Theme-Tokens kennen — sonst hält es z. B.
 * `text-micro` (Schriftgröße) für eine Textfarbe und wirft es neben
 * `text-accent` weg.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['micro'],
      shadow: ['glow', 'panel', 'overlay'],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function hapticFeedback(pattern: 'light' | 'medium' | 'heavy' | 'success' | 'error' = 'light') {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    const patterns = {
      light: 10,
      medium: 20,
      heavy: 40,
      success: [10, 50, 10],
      error: [40, 50, 40],
    };
    navigator.vibrate(patterns[pattern]);
  }
}

export function triggerHaptic(event: React.MouseEvent | React.TouchEvent, pattern: 'light' | 'medium' | 'heavy' | 'success' | 'error' = 'light') {
  hapticFeedback(pattern);
}

/**
 * Safe fetch wrapper that returns parsed JSON or a fallback when the
 * request fails, is aborted, or returns a non-OK status. Centralised so
 * we don't accidentally `.then(r => r.json())` a 401 HTML page and crash
 * the UI on `.filter` / `.map` later. Pass a typed fallback matching the
 * caller's expectation (e.g. `[]` for list endpoints, `null` for objects).
 */
export async function safeFetchJson<T>(
  input: RequestInfo | URL,
  init: RequestInit & { signal?: AbortSignal } = {},
  fallback: T
): Promise<T> {
  try {
    const res = await fetch(input, init);
    if (!res.ok) {
      // 401/403/500 — the body is rarely the JSON shape the caller wants.
      // Don't try to parse HTML error pages; just hand back the fallback.
      if (res.status !== 401 && res.status !== 403) {
        console.warn('[safeFetchJson] Non-OK response', res.status, typeof input === 'string' ? input : input.toString());
      }
      return fallback;
    }
    // res.ok — try to parse JSON. If the body is not JSON (e.g. unexpected
    // empty body), fall back instead of throwing into the caller.
    return (await res.json()) as T;
  } catch (e) {
    if ((e as any)?.name === 'AbortError') return fallback;
    console.warn('[safeFetchJson] Fetch failed:', input, e);
    return fallback;
  }
}

/**
 * Titel-Satz: Halbgeviertstrich nie an den Zeilenanfang („Sommerlager
 * – Aufbau" brach sonst vor dem Strich um) → geschütztes Leerzeichen davor.
 */
export function typesetTitle(title: string | null | undefined): string {
  return (title ?? '').replace(/ ([–—-]) /g, ' $1 ');
}
