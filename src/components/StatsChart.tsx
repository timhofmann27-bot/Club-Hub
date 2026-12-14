import { CheckCircle, HelpCircle, XCircle, Hourglass, type LucideIcon } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { cn } from '../lib/utils';

/**
 * Rückmeldungen je Aktion als gestapelte waagerechte Balken (Teil vom
 * Ganzen). Ersetzt das Recharts-Säulendiagramm mit 4 × 10 dünnen Säulen,
 * das auf dem Handy nicht lesbar war.
 *
 * Status-Farben (Dabei/Vielleicht/Absage/Offen) tragen nie allein die
 * Bedeutung: Legende mit Symbol + Text, und jede Zeile nennt ihre Zahlen
 * als Text (dient zugleich als Tabellenansicht). 2-px-Lücke zwischen den
 * Segmenten, Hover-Tooltip per title.
 */
export interface StatsChartRow {
  name: string;
  fullTitle: string;
  /** ISO-Datum – trennt gleichnamige Serien-Aktionen */
  date?: string;
  Zusagen: number;
  Absagen: number;
  Vielleicht: number;
  Offen: number;
}

const SERIES: { key: 'Zusagen' | 'Vielleicht' | 'Absagen' | 'Offen'; label: string; bar: string; icon: LucideIcon; text: string }[] = [
  { key: 'Zusagen', label: 'Dabei', bar: 'bg-success', icon: CheckCircle, text: 'text-success' },
  { key: 'Vielleicht', label: 'Vielleicht', bar: 'bg-warning', icon: HelpCircle, text: 'text-warning' },
  { key: 'Absagen', label: 'Absage', bar: 'bg-danger', icon: XCircle, text: 'text-danger' },
  { key: 'Offen', label: 'Offen', bar: 'bg-text-dim', icon: Hourglass, text: 'text-text-dim' },
];

export default function StatsChart({ chartData }: { chartData: StatsChartRow[] }) {
  const max = Math.max(1, ...chartData.map((r) => r.Zusagen + r.Vielleicht + r.Absagen + r.Offen));

  return (
    <div>
      <ul className="mb-4 flex flex-wrap gap-x-4 gap-y-1.5" aria-label="Legende">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5 text-xs font-semibold text-text-muted">
            <span className={cn('h-2.5 w-2.5 rounded-xs', s.bar)} aria-hidden="true" />
            {s.label}
          </li>
        ))}
      </ul>

      <ol className="divide-y divide-border">
        {chartData.map((row, i) => {
          const total = row.Zusagen + row.Vielleicht + row.Absagen + row.Offen;
          return (
            <li key={`${row.fullTitle}-${i}`} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 truncate text-sm font-semibold text-text" title={row.fullTitle}>
                  {row.date && <span className="mr-1.5 font-normal tabular-nums text-text-dim">{format(parseISO(row.date), 'dd.MM.')}</span>}
                  {row.fullTitle}
                </p>
                <span className="shrink-0 text-xs tabular-nums text-text-dim">{total} eingeladen</span>
              </div>
              {/* Balkenlänge relativ zur größten Aktion, damit Größen vergleichbar bleiben */}
              <div className="mt-2 flex h-3 gap-0.5" style={{ width: `${Math.max(8, (total / max) * 100)}%` }} aria-hidden="true">
                {SERIES.map((s) =>
                  row[s.key] > 0 ? (
                    <span
                      key={s.key}
                      className={cn('h-full min-w-1 first:rounded-l-xs last:rounded-r-xs', s.bar)}
                      style={{ flexGrow: row[s.key] }}
                      title={`${s.label}: ${row[s.key]}`}
                    />
                  ) : null,
                )}
              </div>
              <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums text-text-muted">
                {SERIES.map((s) => (
                  <span key={s.key} className="flex items-center gap-1">
                    <s.icon className={cn('h-3.5 w-3.5', s.text)} aria-hidden="true" />
                    <span className="sr-only">{s.label}:</span>
                    <span className="font-semibold text-text">{row[s.key]}</span>
                    <span aria-hidden="true">{s.label}</span>
                  </span>
                ))}
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
