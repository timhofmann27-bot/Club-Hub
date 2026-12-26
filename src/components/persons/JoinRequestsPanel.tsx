import { useState } from 'react';
import { CheckCircle, XCircle } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import toast from 'react-hot-toast';
import Avatar from '../Avatar';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';

export interface JoinRequest { id: number; name: string; username: string; personId: number | null; createdAt: string }

/** Offene Beitrittsanfragen (Reiter „Anfragen“ auf /persons, nur Admins). */
export default function JoinRequestsPanel({ requests, onChange }: { requests: JoinRequest[]; onChange: () => void }) {
  const [busy, setBusy] = useState<number | null>(null);

  const decide = async (request: JoinRequest, action: 'approve' | 'reject') => {
    setBusy(request.id);
    try {
      const res = await fetch(`/api/admin/join-requests/${request.id}/${action}`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Das hat nicht geklappt');
      toast.success(action === 'approve' ? `${request.name} ist jetzt im Team` : 'Anfrage abgelehnt');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
      onChange();
    }
  };

  if (requests.length === 0) {
    return <EmptyState icon={CheckCircle} title="Keine offenen Anfragen" hint="Neue Mitglieder kommen über einen Einladungs-Link (Einstellungen → Verein)." />;
  }
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-surface-muted">
      {requests.map((request) => (
        <li key={request.id} className="px-4 py-3">
          <div className="flex items-start gap-3">
            <Avatar name={request.name} avatarUrl={null} size="md" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[0.9375rem] font-semibold text-text">{request.name}</p>
              <p className="truncate text-sm text-text-dim">
                @{request.username} · {format(parseISO(`${request.createdAt.replace(' ', 'T')}Z`), 'dd.MM.yyyy · HH:mm', { locale: de })}
              </p>
              {request.personId && (
                <p className="mt-1 text-sm text-text-muted">Dieses Mitglied hast du schon angelegt. Bestätige nur, wenn es dieselbe Person ist: Das Konto wird mit dem Profil verbunden.</p>
              )}
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button variant="secondary" size="sm" icon={XCircle} disabled={busy === request.id} onClick={() => decide(request, 'reject')}>Ablehnen</Button>
            <Button variant="success" size="sm" icon={CheckCircle} disabled={busy === request.id} onClick={() => decide(request, 'approve')}>Bestätigen</Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
