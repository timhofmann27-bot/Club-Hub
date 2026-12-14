import React from 'react';
import { CheckCircle } from 'lucide-react';
import Panel from '../ui/Panel';
import Sticker from '../ui/Sticker';
import EmptyState from '../ui/EmptyState';
import RsvpRow from '../dashboard/RsvpRow';
import MySuggestionsPanel from './MySuggestionsPanel';
import type { InvitationWithEvent } from '../../types';

interface ProfileEventsTabProps {
  pending: InvitationWithEvent[];
  answered: InvitationWithEvent[];
  /** Erstes Laden ohne vorhandene Daten. */
  loading: boolean;
  onRespond: (token: string, status: 'yes' | 'no' | 'maybe') => void;
}

/** Reiter „Aktionen“ (eigenes Profil): offene und beantwortete Einladungen, eigene Vorschläge. */
export default function ProfileEventsTab({ pending, answered, loading, onRespond }: ProfileEventsTabProps) {
  return (
    <>
      <Panel label="Offene Rückmeldungen" action={pending.length > 0 ? <Sticker tone="accent">{pending.length}</Sticker> : undefined}>
        {loading ? (
          <div className="flex justify-center py-6" role="status" aria-label="Lädt">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-border-strong border-t-accent" />
          </div>
        ) : pending.length === 0 ? (
          <EmptyState compact icon={CheckCircle} title="Alles erledigt" hint="Du hast keine offenen Rückmeldungen." />
        ) : (
          <div className="divide-y divide-border">
            {pending.map((inv) => (
              <RsvpRow key={inv.id} inv={inv} onRespond={onRespond} />
            ))}
          </div>
        )}
      </Panel>

      {answered.length > 0 && (
        <Panel label="Bereits beantwortet" action={<span className="text-xs tabular-nums text-text-dim">{answered.length}</span>}>
          <div className="divide-y divide-border">
            {answered.map((inv) => (
              <RsvpRow key={inv.id} inv={inv} />
            ))}
          </div>
        </Panel>
      )}

      <MySuggestionsPanel />
    </>
  );
}
