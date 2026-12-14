import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { Link } from 'react-router-dom';
import AuthShell from '../components/AuthShell';
import Button from '../components/ui/Button';
import { Input } from '../components/ui/Field';

/**
 * Track B: bestehende Login-Hülle, kein neues Farbsystem.
 * Die Seite zeigt den Ort erst nach gespeicherter Zusage.
 * Signatur: der Ort steht als zwei beschriftete Zeilen, nicht als Karte.
 */

type GuestView = {
  title: string;
  date: string;
  location?: string;
  meeting_point?: string;
  response: null | { name: string; status: 'yes' | 'no' };
};

function formatWhen(value: string): string {
  const normalized = value.includes('T') ? value : value.replace(' ', 'T');
  const parsed = parseISO(normalized);
  if (Number.isNaN(parsed.getTime())) return value;
  return format(parsed, 'EEEE, d. MMMM yyyy, HH:mm', { locale: de }) + ' Uhr';
}

export default function GuestEvent() {
  const { token } = useParams<{ token: string }>();
  const [view, setView] = useState<GuestView | null>(null);
  const [missing, setMissing] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setMissing(false);
    setError('');
    setView(null);
    setName('');
    if (!token) {
      setMissing(true);
      setLoading(false);
      return;
    }
    fetch(`/api/public/guest-link/${encodeURIComponent(token)}`, { credentials: 'include', cache: 'no-store' })
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 404) {
          setMissing(true);
          return;
        }
        if (!res.ok) {
          setError('Die Einladung konnte nicht geladen werden.');
          return;
        }
        const data = await res.json() as GuestView;
        setView(data);
        if (data.response?.name) setName(data.response.name);
      })
      .catch(() => {
        if (!cancelled) setError('Keine Verbindung. Die Einladung ist nicht geladen.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const submit = async (status: 'yes' | 'no') => {
    if (!token || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/public/guest-link/${encodeURIComponent(token)}/respond`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === 'string' ? data.error : 'Die Antwort konnte nicht gespeichert werden.');
        return;
      }
      setView(data as GuestView);
      if (data.response?.name) setName(data.response.name);
    } catch {
      setError('Keine Verbindung. Die Antwort ist nicht gespeichert.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (loading) {
    return <AuthShell title="Gast" subtitle="Einladung wird geladen."><p className="text-sm text-text-muted">Einen Moment.</p></AuthShell>;
  }

  if (error && !view) {
    return (
      <AuthShell title="Nicht geladen" subtitle={error}>
        <p className="text-sm text-text-muted">Titel, Ort und Treffpunkt bleiben verborgen.</p>
      </AuthShell>
    );
  }

  if (missing || !view) {
    return (
      <AuthShell title="Link ungültig" subtitle="Dieser Link gilt nicht mehr. Frag die Orga nach einem neuen.">
        <p className="text-sm text-text-muted">Titel, Ort und Treffpunkt bleiben verborgen.</p>
      </AuthShell>
    );
  }

  const coming = view.response?.status === 'yes';
  const declined = view.response?.status === 'no';

  return (
    <AuthShell
      eyebrow={formatWhen(view.date)}
      title={view.title}
      subtitle={coming
        ? 'Du bist dabei. Ort und Treffpunkt bleiben in diesem Browser gespeichert.'
        : 'Den Ort siehst du erst nach der Zusage, und nur in diesem Browser.'}

    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit('yes');
        }}
      >
        <Input
          id="guest-name"
          label="Dein Name"
          autoComplete="name"
          required
          minLength={2}
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Vor- und Nachname"
        />
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        <div className="grid grid-cols-1 gap-2">
          <Button
            type="button"
            variant={coming ? 'success' : 'primary'}
            size="lg"
            block
            loading={saving}
            aria-pressed={coming}
            onClick={() => void submit('yes')}
          >
            Ich komme
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            block
            disabled={saving}
            aria-pressed={declined}
            onClick={() => void submit('no')}
          >
            Ich komme nicht
          </Button>
        </div>
      </form>

      {coming && view.location && (
        <dl className="mt-6 border-t border-border pt-4">
          <div>
            <dt className="bc-label">Ort</dt>
            <dd className="mt-1 break-words text-lg leading-snug text-text">{view.location}</dd>
          </div>
          {view.meeting_point && (
            <div className="mt-4">
              <dt className="bc-label">Treffpunkt</dt>
              <dd className="mt-1 break-words text-lg leading-snug text-text">{view.meeting_point}</dd>
            </div>
          )}
        </dl>
      )}

      {declined && (
        <p className="mt-5 border-t border-border pt-4 text-sm text-text-muted">
          Du hast abgesagt. Den Ort zeigen wir nicht. Du kannst die Antwort hier ändern.
        </p>
      )}

      <p className="mt-6 text-sm text-text-dim">
        Dein Name sieht die Orga. Kein Konto, keine App.{' '}
        <Link to="/datenschutz" className="underline decoration-border-strong underline-offset-2">Datenschutz</Link>
      </p>
    </AuthShell>
  );
}
