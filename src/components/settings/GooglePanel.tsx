import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Unlink } from 'lucide-react';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import GoogleButton from '../GoogleButton';
import { GOOGLE_RESULT_TEXT, isEmbeddedBrowser } from '../../lib/googleAuthClient';

export interface GoogleStatus { enabled: boolean; linked: boolean; email: string | null; hasPassword: boolean }

/** Google-Anmeldung mit dem eigenen Konto verknüpfen oder trennen. */
export default function GooglePanel({ status, onChange }: { status: GoogleStatus | null; onChange: () => void }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const result = searchParams.get('google');

  useEffect(() => {
    if (!result) return;
    if (result === 'verknuepft') toast.success('Google-Konto verknüpft', { id: 'google' });
    else toast.error(GOOGLE_RESULT_TEXT[result] ?? GOOGLE_RESULT_TEXT.fehler, { id: 'google' });
    setSearchParams((prev) => { prev.delete('google'); return prev; }, { replace: true });
  }, [result, setSearchParams]);

  if (!status || (!status.enabled && !status.linked)) return null;

  const link = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/public/auth/google/link', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Verknüpfen fehlgeschlagen');
      window.location.href = data.url;
    } catch (e: any) {
      toast.error(e.message);
      setBusy(false);
    }
  };

  const unlink = async () => {
    if (!window.confirm('Google-Anmeldung wirklich trennen? Du meldest dich danach mit deinem Passwort an.')) return;
    setBusy(true);
    try {
      const res = await fetch('/api/public/auth/google/link', { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Trennen fehlgeschlagen');
      toast.success('Google-Konto getrennt');
      onChange();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel label="Google-Anmeldung">
      {status.linked ? (
        <>
          <p className="text-sm leading-relaxed text-text-muted">
            Verknüpft{status.email ? <> mit <span className="break-all font-semibold text-text">{status.email}</span></> : ''}.
            {!status.hasPassword && ' Zum Trennen brauchst du zuerst ein Passwort.'}
          </p>
          <Button variant="secondary" block className="mt-3" icon={Unlink} loading={busy} disabled={!status.hasPassword} onClick={unlink}>
            Google-Konto trennen
          </Button>
        </>
      ) : isEmbeddedBrowser(navigator.userAgent) ? (
        <p className="text-sm leading-relaxed text-text-muted">Verknüpfen geht nur im Browser, nicht in der Android-App.</p>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-text-muted">Freiwillig: Verknüpfe dein Google-Konto, um dich ohne Passwort anzumelden. Dein Passwort funktioniert weiterhin.</p>
          <GoogleButton className="mt-3" loading={busy} onClick={link}>Mit Google verknüpfen</GoogleButton>
        </>
      )}
    </Panel>
  );
}
