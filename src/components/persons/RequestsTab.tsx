import React, { useState, useEffect } from 'react';
import { CheckCircle, XCircle, Trash2, Clock, ShieldCheck, Copy } from 'lucide-react';
import Avatar from '../Avatar';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import Sticker from '../ui/Sticker';
import { Select } from '../ui/Field';
import EmptyState from '../ui/EmptyState';
import { ListSkeleton } from '../ui/Skeleton';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import toast from 'react-hot-toast';
import ConfirmModal from '../ConfirmModal';

/**
 * Frühere Zugangsanfragen (Reiter „Anfragen“ auf /persons, nur Admins) mit
 * ihren Zugangsschlüsseln. Neue kommen nicht mehr dazu.
 */
export default function RequestsTab({ onPendingCount }: { onPendingCount?: (count: number) => void }) {
  const [requests, setRequests] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');

  useEffect(() => {
    fetchRequests();
  }, []);

  const fetchRequests = async () => {
    try {
      const res = await fetch('/api/admin/registration-requests');
      if (res.status === 401 || res.status === 403) {
        console.warn("[RegistrationRequests] Keine Admin-Berechtigung");
        toast.error("Keine Admin-Berechtigung");
        setRequests([]);
        return;
      }
      if (res.ok) setRequests(await res.json());
      else setRequests([]);
    } catch (e) {
      console.warn('Fetch failed: /api/admin/registration-requests', e);
      toast.error('Fehler beim Laden der Anfragen');
    } finally {
      setIsLoading(false);
    }
  };

  const handleApprove = async (id: number) => {
    try {
      const res = await fetch(`/api/admin/registration-requests/${id}/approve`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (res.status === 401 || res.status === 403) { toast.error("Keine Admin-Berechtigung"); return; }
      if (res.ok) {
        toast.success('Anfrage genehmigt');
        fetchRequests();
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Fehler beim Genehmigen');
      }
    } catch (e) {
      console.warn('Approve failed:', e);
      toast.error('Fehler beim Genehmigen');
    }
  };

  const handleReject = async (id: number) => {
    try {
      const res = await fetch(`/api/admin/registration-requests/${id}/reject`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (res.status === 401 || res.status === 403) { toast.error("Keine Admin-Berechtigung"); return; }
      if (res.ok) {
        toast.success('Anfrage abgelehnt');
        fetchRequests();
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Fehler beim Ablehnen');
      }
    } catch (e) {
      console.warn('Reject failed:', e);
      toast.error('Fehler beim Ablehnen');
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      const res = await fetch(`/api/admin/registration-requests/${deleteId}`, {
        method: 'DELETE'
      });
      if (res.status === 401 || res.status === 403) { toast.error("Keine Admin-Berechtigung"); setDeleteId(null); return; }
      if (res.ok) {
        toast.success('Anfrage gelöscht');
        setDeleteId(null);
        fetchRequests();
      }
    } catch (e) {
      console.warn('Delete failed:', e);
      toast.error('Fehler beim Löschen');
    }
  };

  const copyLink = (code: string) => {
    const link = `${window.location.origin}/beitreten/${code}`;
    navigator.clipboard.writeText(link);
    toast.success('Registrierungslink kopiert');
  };

  const pendingCount = requests.filter(
    (r: any) => !r.status || r.status === 'pending',
  ).length;

  useEffect(() => {
    if (!isLoading) onPendingCount?.(pendingCount);
  }, [pendingCount, isLoading, onPendingCount]);

  const filteredRequests = requests.filter((r) => {
    if (filter === 'all') return true;
    if (filter === 'pending') return !r.status || r.status === 'pending';
    return r.status === filter;
  });

  const filterTabs = [
    { id: 'pending', label: 'Offen', count: requests.filter((r) => !r.status || r.status === 'pending').length },
    { id: 'approved', label: 'Genehmigt', count: requests.filter((r) => r.status === 'approved').length },
    { id: 'rejected', label: 'Abgelehnt', count: requests.filter((r) => r.status === 'rejected').length },
    { id: 'all', label: 'Alle', count: requests.length },
  ];

  return (
    <div>
      <p className="mb-3 text-sm text-text-muted">Frühere Zugangsanfragen. Genehmigte zeigen ihren Schlüssel, bis er benutzt ist.</p>
      <Select
        id="requests-filter"
        label="Anzeigen"
        value={filter}
        onChange={(e) => setFilter(e.target.value as typeof filter)}
        wrapperClassName="mb-4"
      >
        {filterTabs.map((f) => (
          <option key={f.id} value={f.id}>{f.label} ({f.count})</option>
        ))}
      </Select>

      {isLoading ? (
        <ListSkeleton items={4} />
      ) : filteredRequests.length === 0 ? (
        <Panel>
          <EmptyState
            icon={ShieldCheck}
            title={
              filter === 'pending' ? 'Keine offenen Anfragen' :
              filter === 'approved' ? 'Keine genehmigten Anfragen' :
              filter === 'rejected' ? 'Keine abgelehnten Anfragen' :
              'Keine Anfragen'
            }
            hint="Neue Mitglieder kommen über einen Einladungs-Link (Einstellungen → Verein)."
          />
        </Panel>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface-muted">
          {filteredRequests.map((request) => {
            const isApproved = request.status === 'approved';
            const isRejected = request.status === 'rejected';
            const isPending = !request.status || request.status === 'pending';
            const tone = isApproved ? 'success' : isRejected ? 'danger' : 'warning';
            return (
              <li key={request.id} className="px-4 py-3">
                <div className="flex items-start gap-3">
                  <Avatar name={request.name} avatarUrl={null} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.9375rem] font-semibold text-text">{request.name}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Sticker tone={tone} icon={isApproved ? CheckCircle : isRejected ? XCircle : Clock}>
                        {isApproved ? 'Genehmigt' : isRejected ? 'Abgelehnt' : 'Offen'}
                      </Sticker>
                      <span className="text-xs tabular-nums text-text-dim">
                        {format(parseISO(request.created_at), 'dd.MM.yyyy · HH:mm', { locale: de })}
                      </span>
                    </div>
                  </div>
                  {!isPending && (
                    <IconButton icon={Trash2} label={`Anfrage von ${request.name} löschen`} variant="danger" onClick={() => setDeleteId(request.id)} />
                  )}
                </div>
                {isPending ? (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button variant="secondary" size="sm" icon={XCircle} onClick={() => handleReject(request.id)}>Ablehnen</Button>
                    <Button variant="success" size="sm" icon={CheckCircle} onClick={() => handleApprove(request.id)}>Genehmigen</Button>
                  </div>
                ) : isApproved && request.code ? (
                  <button
                    type="button"
                    onClick={() => copyLink(request.code)}
                    className="mt-3 flex min-h-11 w-full items-center justify-between gap-3 rounded-md border border-border bg-surface-elevated px-3 text-left transition-colors hover:border-accent/40"
                    aria-label={`Registrierungslink für ${request.name} kopieren`}
                  >
                    <span className="min-w-0">
                      <span className="block text-xs text-text-dim">Zugangsschlüssel</span>
                      <span className="block truncate font-mono text-sm font-bold text-text">{request.code}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 font-display text-xs font-bold uppercase tracking-[0.06em] text-accent">
                      <Copy className="h-4 w-4" aria-hidden="true" /> Link
                    </span>
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmModal
        isOpen={deleteId !== null}
        title="Anfrage löschen"
        message="Möchtest du diese Registrierungsanfrage wirklich löschen?"
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}
