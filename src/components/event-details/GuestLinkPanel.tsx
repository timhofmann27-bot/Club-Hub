import { useEffect, useState } from 'react';
import { Copy, Link2, RefreshCw, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import Sticker from '../ui/Sticker';

type GuestRow = { id: number; name: string; status: 'yes' | 'no' };
type GuestLinkState = {
  token: string | null;
  revoked: boolean;
  guests: GuestRow[];
};

const EMPTY: GuestLinkState = { token: null, revoked: false, guests: [] };

export default function GuestLinkPanel({ eventId }: { eventId: string }) {
  const [state, setState] = useState<GuestLinkState>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'rotate' | 'revoke' | null>(null);

  const load = () => {
    fetch(`/api/admin/events/${eventId}/guest-link`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : EMPTY))
      .then((data) => setState({
        token: typeof data.token === 'string' ? data.token : null,
        revoked: Boolean(data.revoked),
        guests: Array.isArray(data.guests) ? data.guests : [],
      }))
      .catch(() => setState(EMPTY));
  };

  useEffect(() => { load(); }, [eventId]);

  const send = async (method: 'POST' | 'DELETE', path = '', body?: object) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/events/${eventId}/guest-link${path}`, {
        method,
        credentials: 'include',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || 'Gast-Link fehlgeschlagen');
        return;
      }
      setState({
        token: typeof data.token === 'string' ? data.token : null,
        revoked: Boolean(data.revoked),
        guests: Array.isArray(data.guests) ? data.guests : [],
      });
      setConfirm(null);
    } catch {
      toast.error('Keine Verbindung');
    } finally {
      setBusy(false);
    }
  };

  const url = state.token ? `${window.location.origin}/gast/${state.token}` : '';
  const yesCount = state.guests.filter((guest) => guest.status === 'yes').length;

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link kopiert');
    } catch {
      toast.error('Kopieren vom Browser blockiert');
    }
  };

  return (
    <Panel label="Gast-Link" bar="accent" action={state.token ? <Sticker tone="success">{yesCount} Zusagen</Sticker> : undefined}>
      <p className="mb-3 text-sm leading-relaxed text-text-muted">
        Ein Link für diese Aktion. Gäste geben nur den Namen an und sagen zu oder ab. Ort und Treffpunkt erst nach der Zusage, nur in demselben Browser.
      </p>
      {!state.token ? (
        <Button size="sm" icon={Link2} loading={busy} onClick={() => void send('POST')}>
          {state.revoked ? 'Neuen Link erzeugen' : 'Link erzeugen'}
        </Button>
      ) : (
        <div className="space-y-2">
          <p className="break-all font-mono text-xs leading-relaxed text-text-dim">{url}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon={Copy} onClick={() => void copy()}>Kopieren</Button>
            {confirm === 'rotate' ? (
              <Button size="sm" variant="danger" loading={busy} onClick={() => void send('POST', '', { rotate: true })}>
                Alten Link ungültig machen
              </Button>
            ) : (
              <Button size="sm" variant="secondary" icon={RefreshCw} disabled={busy} onClick={() => setConfirm('rotate')}>
                Neuen Link
              </Button>
            )}
            {confirm === 'revoke' ? (
              <Button size="sm" variant="danger" loading={busy} onClick={() => void send('DELETE')}>
                Link schließen
              </Button>
            ) : (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm('revoke')}>
                Schließen
              </Button>
            )}
          </div>
          {confirm && (
            <p className="text-sm text-text-muted">
              {confirm === 'rotate'
                ? 'Die bisherige Adresse funktioniert danach nicht mehr. Wer schon geantwortet hat, braucht den neuen Link, um den Ort wieder zu sehen.'
                : 'Der Link zeigt danach nichts mehr, auch keinen Ort. Die Namen bleiben in der Liste.'}
            </p>
          )}
        </div>
      )}
      {state.guests.length > 0 && (
        <ul className="mt-4 divide-y divide-border border-t border-border">
          {state.guests.map((guest) => (
            <li key={guest.id} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0 truncate text-sm text-text">{guest.name}</span>
              <span className="flex shrink-0 items-center gap-1">
                <Sticker tone={guest.status === 'yes' ? 'success' : 'danger'}>
                  {guest.status === 'yes' ? 'Zusage' : 'Absage'}
                </Sticker>
                <IconButton
                  icon={Trash2}
                  label={`${guest.name} aus der Gästeliste entfernen`}
                  variant="danger"
                  disabled={busy}
                  onClick={() => void send('DELETE', `/guests/${guest.id}`)}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
