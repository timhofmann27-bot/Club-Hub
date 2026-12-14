/**
 * Hilfen für Strafenkatalog und vergebene Strafen (Client + Server + Tests).
 *
 * Eine Strafe ist ENTWEDER eine Sachstrafe (Freitext, `in_kind_penalty`)
 * ODER eine Geldstrafe (`amount_cents`) – oder hat keins von beidem.
 */
import { formatEuro, parseEuroInput } from './merchPricing.ts';

export interface PenaltyTextSource {
  title: string;
  in_kind_penalty: string | null;
  amount_cents?: number | null;
}

export type PenaltyKind = 'money' | 'in_kind' | 'none';

export function penaltyKind(entry: Pick<PenaltyTextSource, 'in_kind_penalty' | 'amount_cents'>): PenaltyKind {
  if (entry.amount_cents != null && entry.amount_cents > 0) return 'money';
  return entry.in_kind_penalty?.trim() ? 'in_kind' : 'none';
}

/** Beschriftung + Wert der Strafe, z. B. { label: 'Geldstrafe', value: '10,00 €' }; null ohne Strafe. */
export function penaltyDetail(entry: Pick<PenaltyTextSource, 'in_kind_penalty' | 'amount_cents'>): { label: string; value: string } | null {
  const kind = penaltyKind(entry);
  if (kind === 'money') return { label: 'Geldstrafe', value: formatEuro(entry.amount_cents as number) };
  if (kind === 'in_kind') return { label: 'Sachstrafe', value: (entry.in_kind_penalty as string).trim() };
  return null;
}

/** Einzeiliger Text einer Strafe: „Titel – Geldstrafe: 10,00 €“ bzw. „Titel – Sachstrafe: …“. */
export function describePenalty(entry: PenaltyTextSource): string {
  const detail = penaltyDetail(entry);
  return detail ? `${entry.title} – ${detail.label}: ${detail.value}` : entry.title;
}

/**
 * Alter Freitext, der nur ein Euro-Betrag ist („10€“, „5,50 €“, „€ 5“) → Cent.
 * Ohne €-Zeichen (z. B. „10“ – könnten auch Liegestütze sein) → null.
 */
export function parseEuroPenaltyText(text: string | null | undefined): number | null {
  const trimmed = text?.trim() ?? '';
  if (!trimmed.includes('€')) return null;
  if (!/^(€\s*)?\d+([.,]\d{1,2})?(\s*€)?$/.test(trimmed)) return null;
  const cents = parseEuroInput(trimmed);
  return cents != null && cents > 0 ? cents : null;
}

export type PenaltyStatus = 'open' | 'done' | 'revoked';

export const PENALTY_STATUS_LABEL: Record<PenaltyStatus, string> = {
  open: 'Offen',
  done: 'Erledigt',
  revoked: 'Aufgehoben',
};

/** Status-Text; bei Geldstrafen heißt „Erledigt“ „Bezahlt“. */
export function penaltyStatusLabel(status: PenaltyStatus, entry: Pick<PenaltyTextSource, 'in_kind_penalty' | 'amount_cents'>): string {
  if (status === 'done' && penaltyKind(entry) === 'money') return 'Bezahlt';
  return PENALTY_STATUS_LABEL[status];
}

/** Summe offener Geldstrafen (Cent) und deren Anzahl. */
export function sumOpenMoney(rows: Array<{ status: string; amount_cents?: number | null }>): { cents: number; count: number } {
  let cents = 0;
  let count = 0;
  for (const r of rows) {
    if (r.status === 'open' && r.amount_cents != null && r.amount_cents > 0) {
      cents += r.amount_cents;
      count += 1;
    }
  }
  return { cents, count };
}
