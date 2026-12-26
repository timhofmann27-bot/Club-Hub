import { useSearchParams } from 'react-router-dom';
import { Gavel, ListChecks, User, Wallet } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Tabs from '../components/ui/Tabs';
import { useAuth } from '../contexts/AuthContext';
import { PenaltyCatalogRules } from '../components/satzung/RulesTab';
import PenaltiesTab from '../components/satzung/PenaltiesTab';
import DuesTab from '../components/satzung/DuesTab';
import MyDuesPanel from '../components/satzung/MyDuesPanel';
import MyPenaltiesPanel from '../components/profile/MyPenaltiesPanel';

type SatzungTab = 'regeln' | 'strafen' | 'beitraege' | 'meine';

/**
 * /satzung – Regeln, Strafen und Beiträge des Teams.
 * Admins und Rollen mit Kassenrecht (Schatzmeister) sehen Verwaltung +
 * „Für mich“; alle anderen sehen die Regeln lesend und ihre eigenen
 * offenen Strafen und Beiträge unter „Für mich“ (`?tab=meine`).
 * Der alte Pfad /strafenkatalog leitet hierher um (src/App.tsx).
 */
export default function SatzungPage() {
  const { canFinance } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const allowed: SatzungTab[] = canFinance ? ['regeln', 'strafen', 'beitraege', 'meine'] : ['regeln', 'meine'];
  const requested = searchParams.get('tab') as SatzungTab | null;
  const tab: SatzungTab = requested && allowed.includes(requested) ? requested : 'regeln';

  const setTab = (next: SatzungTab) => {
    setSearchParams(next === 'regeln' ? {} : { tab: next }, { replace: true });
  };

  const tabs = canFinance
    ? [
        { id: 'regeln', label: 'Regeln', icon: Gavel },
        { id: 'strafen', label: 'Strafen', icon: ListChecks },
        { id: 'beitraege', label: 'Beiträge', icon: Wallet },
        { id: 'meine', label: 'Für mich', icon: User },
      ]
    : [
        { id: 'regeln', label: 'Regeln', icon: Gavel },
        { id: 'meine', label: 'Für mich', icon: User },
      ];

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader
        eyebrow="Regeln"
        title="Satzung"
        subtitle={
          canFinance
            ? 'Regeln, Strafen und Beiträge eures Teams.'
            : 'Was bei euch gilt – und was für dich offen ist.'
        }
        className="mb-1"
      />

      <div className="sticky top-[var(--app-header-h)] z-30 -mx-[var(--page-gutter)] bg-surface/95 px-[var(--page-gutter)] backdrop-blur-md">
        <Tabs
          items={tabs}
          value={tab}
          onChange={(v) => setTab(v as SatzungTab)}
          label="Bereiche der Satzung"
          idPrefix="satzung"
          fill
          swipeable
        />
      </div>

      {tab === 'regeln' && <PenaltyCatalogRules onAwarded={() => setTab('strafen')} />}
      {tab === 'strafen' && canFinance && <PenaltiesTab />}
      {tab === 'beitraege' && canFinance && <DuesTab />}
      {tab === 'meine' && (
        <div className="space-y-4">
          <MyDuesPanel />
          <MyPenaltiesPanel showEmpty />
        </div>
      )}
    </div>
  );
}
