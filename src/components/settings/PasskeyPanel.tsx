import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Fingerprint, Trash2 } from 'lucide-react';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import {
  isWebAuthnAvailable, listPasskeys, registerPasskey, removePasskey,
  type PasskeyCredential,
} from '../../lib/webauthnClient';

/** Fingerabdruck-/Passkey-Anmeldung – für alle Konten. */
export default function PasskeyPanel() {
  const [passkeys, setPasskeys] = useState<PasskeyCredential[]>([]);
  const [supported, setSupported] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    try {
      setPasskeys(await listPasskeys());
    } catch (e) {
      // Nicht fatal – die Karte zeigt dann einfach eine leere Liste.
      console.warn('[passkey] list failed:', e);
    }
  };

  useEffect(() => {
    isWebAuthnAvailable().then(setSupported).catch(() => setSupported(false));
    refresh();
  }, []);

  const add = async () => {
    setBusy(true);
    try {
      await registerPasskey('Fingerabdruck / Passkey');
      await refresh();
      toast.success('Fingerabdruck aktiviert');
    } catch (e: any) {
      toast.error(e?.message || 'Fingerabdruck konnte nicht aktiviert werden');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Diesen Fingerabdruck wirklich entfernen? Du kannst dich damit danach nicht mehr anmelden.')) return;
    setBusy(true);
    try {
      await removePasskey(id);
      await refresh();
      toast.success('Fingerabdruck entfernt');
    } catch (e: any) {
      toast.error(e?.message || 'Fingerabdruck konnte nicht entfernt werden');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel label="Fingerabdruck-Anmeldung">
      <p className="text-sm leading-relaxed text-text-muted">Statt Passwort mit Fingerabdruck, Gesicht oder Gerätesperre anmelden.</p>
      {!supported ? (
        <p className="mt-3 text-sm text-text-dim">
          Dieses Gerät bietet keine Fingerabdruck-Anmeldung an. Richte eine Displaysperre ein oder nutze einen aktuellen Browser.
        </p>
      ) : (
        <>
          {passkeys.length > 0 ? (
            <ul className="mt-3 divide-y divide-border border-y border-border">
              {passkeys.map((pk) => (
                <li key={pk.id} className="flex items-center gap-3 py-2">
                  <Fingerprint className="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-text">{pk.label || 'Fingerabdruck / Passkey'}</p>
                    <p className="text-xs text-text-dim">
                      {pk.last_used_at ? `Zuletzt genutzt: ${new Date(pk.last_used_at).toLocaleDateString('de-DE')}` : 'Noch nicht genutzt'}
                    </p>
                  </div>
                  <IconButton icon={Trash2} label="Fingerabdruck entfernen" variant="danger" disabled={busy} onClick={() => remove(pk.id)} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-text-dim">Noch kein Fingerabdruck hinterlegt.</p>
          )}
          <Button variant="secondary" block className="mt-3" icon={Fingerprint} loading={busy} onClick={add}>
            {passkeys.length > 0 ? 'Weiteres Gerät hinzufügen' : 'Fingerabdruck aktivieren'}
          </Button>
        </>
      )}
    </Panel>
  );
}
