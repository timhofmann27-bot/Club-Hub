import { Archive, BarChart as BarChartIcon, Calendar, Mail, Users } from 'lucide-react';
import Panel from '../ui/Panel';
import Scoreboard from '../ui/Scoreboard';
import EmptyState from '../ui/EmptyState';
import StatsChart from '../StatsChart';

export interface OrgaStats {
  events?: number;
  archived_events?: number;
  archived_pct?: number;
  persons?: number;
  invites?: number;
  eventBreakdown?: Array<{
    title: string;
    date?: string;
    yes_count: number;
    no_count: number;
    maybe_count: number;
    pending_count: number;
  }>;
  [key: string]: unknown;
}

/** Bereich „Statistik“ der Orga-Übersicht (früher eigene Seite /stats). */
export default function StatsSection({ stats }: { stats: OrgaStats }) {
  const chartData = (stats.eventBreakdown ?? []).slice(0, 10).map((e) => ({
    name: e.title,
    fullTitle: e.title,
    date: e.date,
    Zusagen: e.yes_count,
    Absagen: e.no_count,
    Vielleicht: e.maybe_count,
    Offen: e.pending_count,
  }));

  return (
    <section id="statistik" aria-labelledby="statistik-title" className="scroll-mt-24 space-y-4 pt-2">
      <h2 id="statistik-title" className="bc-label">Statistik</h2>
      <Scoreboard
        items={[
          { label: 'Aktionen', value: stats.events ?? 0, icon: Calendar },
          { label: 'Archiviert', value: stats.archived_events ?? 0, icon: Archive, hint: `${Math.round(stats.archived_pct ?? 0)} % aller Aktionen` },
          { label: 'Mitglieder', value: stats.persons ?? 0, icon: Users },
          { label: 'Einladungen', value: stats.invites ?? 0, icon: Mail },
        ]}
      />
      <Panel label="Rückmeldungen je Aktion" action={<span className="text-xs text-text-dim">letzte 10</span>}>
        {chartData.length === 0 ? (
          <EmptyState compact icon={BarChartIcon} title="Noch keine Daten" hint="Lege Aktionen an und lade Mitglieder ein, dann erscheinen hier die Rückmeldungen." />
        ) : (
          <StatsChart chartData={chartData} />
        )}
      </Panel>
    </section>
  );
}
