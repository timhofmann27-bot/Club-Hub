import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle, Copy, KeyRound, XCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import PageHeader from '../components/ui/PageHeader';
import Panel from '../components/ui/Panel';
import Button from '../components/ui/Button';

type ResetRequest = {
  id: number;
  mode: 'member' | 'admin';
  username: string;
  status: string;
  requestedAt?: string;
};

async function responseError(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  return typeof data?.error === 'string' ? data.error : fallback;
}

function csrfHeaders(): HeadersInit {
  const raw = document.cookie.split('; ').find((part) => part.startsWith('csrf_token='))?.split('=')[1];
  return raw ? { 'X-CSRF-Token': decodeURIComponent(raw) } : {};
}

export default function PasswordResetRequests() {
  const { isAdmin, loading } = useAuth();
  const [requests, setRequests] = useState<ResetRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState('');
  // The plaintext code exists only in component memory after approve. Never
  // put it in a notification, URL, persistent store, list response or log.
  const [issuedCode, setIssuedCode] = useState<{ id: number; code: string } | null>(null);
  const mounted = useRef(true);

  const loadRequests = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch('/api/password-reset/requests', { credentials: 'include', cache: 'no-store', signal });
      if (!res.ok) throw new Error(await responseError(res, res.status === 401 || res.status === 403 ? 'Keine Admin-Berechtigung.' : 'Anfragen konnten nicht geladen werden.'));
      const data: unknown = await res.json();
      const rows = Array.isArray(data) ? data : (data && typeof data === 'object' && 'requests' in data ? data.requests : null);
      if (!Array.isArray(rows)) throw new Error('Ungültige Antwort beim Laden der Anfragen.');
      if (mounted.current) {
        // Explicit projection: even if an API regression leaks codes in GET,
        // the UI only receives request metadata, never a secret from the list.
        setRequests(rows.filter((row) => row && typeof row.id === 'number' && typeof row.username === 'string' && (row.mode === 'admin' || row.mode === 'member'))
          .map((row) => ({ id: row.id, username: row.username, mode: row.mode, status: row.status, requestedAt: row.requestedAt })));
        setError('');
      }
    } catch (cause) {
      if (signal?.aborted || !mounted.current) return;
      setRequests([]);
      setError(cause instanceof Error ? cause.message : 'Anfragen konnten nicht geladen werden.');
    } finally {
      if (mounted.current && !signal?.aborted) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (loading || !isAdmin) { setIsLoading(false); return; }
    const controller = new AbortController();
    void loadRequests(controller.signal);
    return () => {
      mounted.current = false;
      controller.abort();
      setIssuedCode(null);
    };
  }, [loading, isAdmin, loadRequests]);

  const decide = async (id: number, decision: 'approve' | 'reject') => {
    if (!isAdmin || busyId !== null || issuedCode) return;
    if (decision === 'reject' && !window.confirm('Passwort-Anfrage wirklich ablehnen?')) return;
    setError('');
    setBusyId(id);
    try {
      const res = await fetch(`/api/password-reset/requests/${encodeURIComponent(id)}/${decision}`, {
        method: 'POST', credentials: 'include', headers: csrfHeaders(),
      });
      if (!res.ok) throw new Error(await responseError(res, 'Anfrage konnte nicht bearbeitet werden.'));
      if (decision === 'approve') {
        const data = await res.json().catch(() => ({}));
        if (typeof data?.code !== 'string' || !data.code) {
          throw new Error('Anfrage freigegeben, aber kein Einmalcode empfangen. Bitte Verwaltung kontaktieren.');
        }
        if (mounted.current) setIssuedCode({ id, code: data.code });
      }
      if (mounted.current) {
        await loadRequests();
      }
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : 'Anfrage konnte nicht bearbeitet werden.');
    } finally {
      if (mounted.current) setBusyId(null);
    }
  };

  const copyCode = async () => {
    if (!issuedCode) return;
    try {
      await navigator.clipboard.writeText(issuedCode.code);
      if (mounted.current) setError('Code kopiert. Bitte nur über einen sicheren direkten Weg weitergeben.');
    } catch {
      setError('Kopieren fehlgeschlagen. Bitte Code direkt ablesen.');
    }
  };

  if (loading || isLoading) return <p role="status">Passwort-Anfragen werden geladen …</p>;
  if (!isAdmin) return <Panel><p role="alert">Nur die Verwaltung kann Passwort-Anfragen bearbeiten.</p></Panel>;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader eyebrow="Verwaltung" title="Passwort-Anfragen" subtitle="Konto prüfen, freigeben und den Einmalcode persönlich an die anfragende Person übermitteln." />
      {error && <p role="alert" className="rounded-md border border-border p-3 text-sm text-danger">{error}</p>}
      {issuedCode && (
        <Panel>
          <div className="space-y-3">
            <h2 className="flex items-center gap-2 font-display font-bold"><KeyRound className="h-5 w-5" /> Einmalcode – nur jetzt sichtbar</h2>
            <p className="text-sm text-text-muted">Diesen Code direkt an die berechtigte Person weitergeben. Es wird nichts automatisch versendet; nach Verlassen dieser Seite kann der Code nicht erneut angezeigt werden.</p>
            <p className="break-all font-mono text-lg font-bold tracking-wider text-text" aria-label="Einmalcode">{issuedCode.code}</p>
            <Button icon={Copy} variant="secondary" onClick={copyCode}>Code kopieren</Button>
            <Button variant="ghost" onClick={() => setIssuedCode(null)}>Code ausblenden</Button>
          </div>
        </Panel>
      )}
      {requests.length === 0 && !error ? <Panel><p>Keine Passwort-Anfragen vorhanden.</p></Panel> : (
        <ul className="space-y-3">
          {requests.map((request) => (
            <li key={request.id}>
              <Panel>
                <div className="space-y-2">
                  <p className="font-semibold text-text">{request.username}</p>
                  <p className="text-sm text-text-muted">{request.mode === 'admin' ? 'Verwaltungskonto' : 'Mitgliederkonto'} · {request.status === 'pending' ? 'Offen' : request.status === 'approved' ? 'Genehmigt' : 'Abgelehnt'}
                    {request.requestedAt && !Number.isNaN(Date.parse(request.requestedAt)) ? ` · ${new Date(request.requestedAt).toLocaleString('de-DE')}` : ''}</p>
                  {request.status === 'pending' && (
                    <div className="flex flex-wrap gap-2">
                      <Button variant="success" icon={CheckCircle} disabled={busyId !== null || !!issuedCode} loading={busyId === request.id} onClick={() => void decide(request.id, 'approve')}>Freigeben</Button>
                      <Button variant="secondary" icon={XCircle} disabled={busyId !== null || !!issuedCode} onClick={() => void decide(request.id, 'reject')}>Ablehnen</Button>
                    </div>
                  )}
                </div>
              </Panel>
            </li>
          ))}
        </ul>
      )}
      <Button variant="ghost" onClick={() => { setIsLoading(true); void loadRequests(); }}>Anfragen aktualisieren</Button>
    </div>
  );
}
