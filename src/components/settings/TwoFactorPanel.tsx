import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Shield, ShieldCheck } from 'lucide-react';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import Sticker from '../ui/Sticker';
import { Input } from '../ui/Field';

interface TwoFactorPanelProps {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}

/** Zwei-Faktor-Anmeldung für das Admin-Konto. */
export default function TwoFactorPanel({ enabled, onChange }: TwoFactorPanelProps) {
  const [settingUp, setSettingUp] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);

  const reset = () => {
    setSettingUp(false);
    setSecret(null);
    setQrUrl(null);
    setCode('');
  };

  const setup = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/2fa/setup');
      if (res.status === 401 || res.status === 403) { toast.error('Keine Admin-Berechtigung'); return; }
      if (!res.ok) { toast.error('Fehler beim Abrufen der 2FA-Einrichtung'); return; }
      const data = await res.json();
      setSecret(data.secret);
      setQrUrl(data.otpauthUrl);
      setSettingUp(true);
    } catch (e) {
      console.warn('2FA setup failed:', e);
      toast.error('Netzwerkfehler');
    } finally {
      setLoading(false);
    }
  };

  const enable = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/2fa/enable', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, secret }),
      });
      if (res.status === 401 || res.status === 403) { toast.error('Keine Admin-Berechtigung'); return; }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Verifizierung fehlgeschlagen');
        return;
      }
      toast.success('2FA aktiviert');
      onChange(true);
      reset();
    } catch (e) {
      console.warn('2FA enable failed:', e);
      toast.error('Netzwerkfehler');
    } finally {
      setLoading(false);
    }
  };

  const disable = async () => {
    if (!window.confirm('Möchtest du die Zwei-Faktor-Authentifizierung wirklich deaktivieren? Dein Account ist danach weniger geschützt.')) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/2fa/disable', { method: 'POST', credentials: 'include' });
      if (res.status === 401 || res.status === 403) { toast.error('Keine Admin-Berechtigung'); return; }
      if (!res.ok) { toast.error('Fehler beim Deaktivieren von 2FA'); return; }
      toast.success('2FA deaktiviert');
      onChange(false);
    } catch (e) {
      console.warn('2FA disable failed:', e);
      toast.error('Netzwerkfehler');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Panel label="Zwei-Faktor-Anmeldung (2FA)" action={enabled ? <Sticker tone="success" icon={ShieldCheck}>Aktiv</Sticker> : undefined}>
      {enabled ? (
        <div className="space-y-3">
          <p className="text-sm text-text-muted">Dein Admin-Konto ist durch einen zusätzlichen Einmalcode gesichert.</p>
          <Button variant="secondary" block className="text-danger" loading={loading} onClick={disable}>
            2FA deaktivieren
          </Button>
        </div>
      ) : settingUp ? (
        <div className="space-y-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-text-muted marker:text-accent">
            <li>QR-Code mit einer Authenticator-App scannen (z. B. Google Authenticator, Bitwarden).</li>
            <li>Klappt das nicht, den Schlüssel unten manuell eingeben.</li>
            <li>Den 6-stelligen Code zur Bestätigung eintragen.</li>
          </ol>
          {qrUrl && (
            <img
              src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(qrUrl)}`}
              alt="QR-Code für die Authenticator-App"
              className="mx-auto h-48 w-48 rounded-md bg-white p-2"
            />
          )}
          {secret && (
            <div className="text-center">
              <p className="bc-label bc-label--plain mb-1.5 justify-center">Schlüssel zur manuellen Eingabe</p>
              <code className="select-all break-all rounded-sm border border-border bg-surface-elevated px-3 py-1.5 font-mono text-sm font-bold tracking-wider text-text">{secret}</code>
            </div>
          )}
          <Input
            id="settings-2fa-code"
            label="Bestätigungscode"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            autoComplete="one-time-code"
            placeholder="000000"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className="text-center font-mono text-lg font-bold tracking-[0.5em]"
          />
          <div className="grid grid-cols-[1fr_2fr] gap-2">
            <Button variant="secondary" onClick={reset}>Abbrechen</Button>
            <Button icon={ShieldCheck} loading={loading} disabled={code.length !== 6} onClick={enable}>
              Aktivieren
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-text-muted">
            Beim Anmelden brauchst du dann neben dem Passwort einen Code aus der Authenticator-App auf deinem Smartphone.
          </p>
          <Button block icon={Shield} loading={loading} onClick={setup}>2FA einrichten</Button>
        </div>
      )}
    </Panel>
  );
}
