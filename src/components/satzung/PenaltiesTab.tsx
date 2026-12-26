import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Ban, Check, RotateCcw } from 'lucide-react';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import Sticker from '../ui/Sticker';
import Tabs from '../ui/Tabs';
import EmptyState from '../ui/EmptyState';
import ActionMenu from '../ui/ActionMenu';
import ConfirmModal from '../ConfirmModal';
import { describePenalty, penaltyKind, penaltyStatusLabel, sumOpenMoney } from '../../lib/penaltyCatalog.ts';
import { formatEuro } from '../../lib/merchPricing';
import { cn } from '../../lib/utils';
import type { Penalty } from '../../types';
import { api, formatDate, jsonInit } from './shared';

type PenaltyFilter = 'open' | 'done' | 'all';

/** Reiter „Strafen“: vergebene Strafen, offen → erledigt/bezahlt, aufheben. */
export default function PenaltiesTab() {
  const [filter, setFilter] = useState<PenaltyFilter>('open');
  const [rows, setRows] = useState<Penalty[] | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toRevoke, setToRevoke] = useState<Penalty | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api<Penalty[]>(`/api/admin/penalties?status=${filter}`));
    } catch (e: any) {
      toast.error(e?.message || 'Strafen konnten nicht geladen werden');
      setRows([]);
    }
  }, [filter]);

  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);

  const setStatus = async (row: Penalty, status: Penalty['status']) => {
    setBusyId(row.id);
    try {
      await api(`/api/admin/penalties/${row.id}`, jsonInit('PATCH', { status }));
      const money = penaltyKind(row) === 'money';
      toast.success(status === 'done' ? (money ? 'Als bezahlt markiert' : 'Als erledigt markiert') : status === 'open' ? 'Wieder offen' : 'Strafe aufgehoben');
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <Tabs
        variant="segmented"
        items={[
          { id: 'open', label: 'Offen' },
          { id: 'done', label: 'Erledigt' },
          { id: 'all', label: 'Alle' },
        ]}
        value={filter}
        onChange={(id) => setFilter(id as PenaltyFilter)}
        label="Strafen filtern"
      />

      {rows && filter !== 'done' && (() => {
        const open = sumOpenMoney(rows);
        return open.count > 0 ? (
          <Panel tone="warning" padding="sm">
            <p className="text-sm text-text">
              <span className="bc-label bc-label--plain mr-1.5">Offen</span>
              <strong className="font-semibold tabular-nums">{formatEuro(open.cents)}</strong>
              <span className="text-text-muted"> · {open.count} Geldstrafe{open.count === 1 ? '' : 'n'}</span>
            </p>
          </Panel>
        ) : null;
      })()}

      {rows === null ? (
        <p className="text-sm text-text-dim">Wird geladen …</p>
      ) : rows.length === 0 ? (
        <EmptyState
          compact
          icon={Check}
          title={filter === 'open' ? 'Keine offenen Strafen' : 'Keine Strafen'}
          hint="Strafen vergibst du im Reiter „Regeln“ über „Vergeben“."
        />
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => {
            const revoked = row.status === 'revoked';
            return (
              <li key={row.id}>
                <Panel
                  bar={row.status === 'open' ? 'warning' : row.status === 'done' ? 'success' : false}
                  className={cn(revoked && 'opacity-60')}
                >
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-display text-[1.0625rem] font-bold leading-snug text-text">{row.person_name}</p>
                        <Sticker tone={row.status === 'open' ? 'warning' : row.status === 'done' ? 'success' : 'neutral'}>
                          {penaltyStatusLabel(row.status, row)}
                        </Sticker>
                      </div>
                      <p className={cn('mt-1 text-sm text-text', revoked && 'line-through')}>{describePenalty(row)}</p>
                      {row.note && <p className="mt-1 text-sm text-text-muted">{row.note}</p>}
                      <p className="mt-1 text-sm text-text-dim">
                        {formatDate(row.created_at)}
                        {row.event_title ? ` · ${row.event_title}` : ''}
                        {row.status === 'done' && row.resolved_at
                          ? ` · ${penaltyKind(row) === 'money' ? 'bezahlt' : 'erledigt'} ${formatDate(row.resolved_at)}`
                          : ''}
                      </p>
                    </div>
                    {!revoked && (
                      <ActionMenu
                        triggerLabel={`Weitere Aktionen für ${row.person_name}`}
                        items={[{ label: 'Aufheben', icon: Ban, danger: true, onClick: () => setToRevoke(row) }]}
                      />
                    )}
                  </div>
                  {!revoked && (
                    <div className="mt-3 border-t border-border pt-3">
                      {row.status === 'open' ? (
                        <Button
                          variant="success"
                          size="sm"
                          icon={Check}
                          loading={busyId === row.id}
                          onClick={() => void setStatus(row, 'done')}
                        >
                          {penaltyKind(row) === 'money' ? 'Bezahlt' : 'Erledigt'}
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={RotateCcw}
                          loading={busyId === row.id}
                          onClick={() => void setStatus(row, 'open')}
                        >
                          Wieder offen
                        </Button>
                      )}
                    </div>
                  )}
                </Panel>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmModal
        isOpen={toRevoke !== null}
        title="Strafe aufheben?"
        message={`Die Strafe „${toRevoke?.title ?? ''}“ für ${toRevoke?.person_name ?? ''} wird aufgehoben und verschwindet aus dem Profil des Mitglieds.`}
        confirmLabel="Aufheben"
        onConfirm={() => {
          const row = toRevoke;
          setToRevoke(null);
          if (row) void setStatus(row, 'revoked');
        }}
        onCancel={() => setToRevoke(null)}
      />
    </div>
  );
}
