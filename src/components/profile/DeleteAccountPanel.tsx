import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Trash2, Check, X } from 'lucide-react';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import Sheet from '../ui/Sheet';
import { Input } from '../ui/Field';
import { useAuth } from '../../contexts/AuthContext';

const CONFIRM_WORD = 'LÖSCHEN';

/**
 * Eigenes Konto vollständig löschen (Einstellungen → Konto).
 * Absicherung: Passwort (falls vorhanden) + „LÖSCHEN“ tippen.
 * `teamless`: Konto ohne Team (Startseite /beitreten), es gibt kein Profil.
 */
export default function DeleteAccountPanel({ teamless }: { teamless?: { hasPassword: boolean } }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [hasProfile, setHasProfile] = useState(!!teamless);
  const [hasPassword, setHasPassword] = useState(teamless?.hasPassword ?? true);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (teamless) return;
    fetch('/api/public/profile', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setHasProfile(true);
        setHasPassword(d.has_password !== false);
      })
      .catch(() => {});
  }, [!teamless]);

  if (!hasProfile) return null;

  const ready = confirm.trim().toUpperCase() === CONFIRM_WORD && (!hasPassword || password.length > 0);

  const close = () => {
    if (deleting) return;
    setOpen(false);
    setPassword('');
    setConfirm('');
  };

  const submit = async () => {
    if (!ready) return;
    setDeleting(true);
    try {
      const res = await fetch(teamless ? '/api/auth/account' : '/api/public/profile', {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: hasPassword ? password : undefined, confirm }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Konto konnte nicht gelöscht werden');
      toast.success('Dein Konto wurde gelöscht. Mach’s gut!', { duration: 6000 });
      await logout().catch(() => {});
      navigate('/login', { replace: true });
    } catch (e: any) {
      toast.error(e?.message || 'Konto konnte nicht gelöscht werden');
      setDeleting(false);
    }
  };

  return (
    <Panel tone="danger">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-[1.0625rem] font-bold text-text">Konto löschen</p>
          <p className="mt-0.5 text-sm text-text-dim">{teamless ? 'Deine Anmeldung wird endgültig gelöscht.' : 'Dein Profil und deine persönlichen Daten werden endgültig gelöscht.'}</p>
        </div>
        <Button variant="danger" size="sm" icon={Trash2} onClick={() => setOpen(true)}>Löschen</Button>
      </div>

      <Sheet isOpen={open} onClose={close} title="Konto endgültig löschen" desktopCenter lockClose={deleting}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div className="space-y-3 text-sm leading-relaxed">
            {!teamless && (<>
            <div>
              <p className="bc-label bc-label--plain mb-1.5 text-danger">Wird gelöscht</p>
              <ul className="space-y-1 text-text-muted">
                {[
                  'Login, Profil, Profilbild, E-Mail, Bio',
                  'Coins, XP, Erfolge, Strafen, Shop-Käufe',
                  'Benachrichtigungen, Push, Fingerabdruck-Anmeldung',
                  'Stimmen in Umfragen, Reaktionen, Fahrten, Vorschläge',
                  'Offene Shop-Bestellungen werden storniert',
                ].map((t) => (
                  <li key={t} className="flex gap-2"><X className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />{t}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="bc-label bc-label--plain mb-1.5">Bleibt anonym stehen</p>
              <ul className="space-y-1 text-text-muted">
                <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />Beiträge, Kommentare, Nachrichten und Fotos – als „Ehemaliges Mitglied“, damit Unterhaltungen lesbar bleiben</li>
              </ul>
            </div>
            </>)}
            <p className="font-semibold text-text">Das lässt sich nicht rückgängig machen.</p>
          </div>

          {hasPassword && (
            <Input
              id="delete-account-password"
              label="Dein Passwort"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          )}
          <Input
            id="delete-account-confirm"
            label={`Zur Bestätigung ${CONFIRM_WORD} eintippen`}
            autoComplete="off"
            autoCapitalize="characters"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder={CONFIRM_WORD}
          />
          <Button type="submit" variant="danger" block size="lg" icon={Trash2} loading={deleting} disabled={!ready}>
            Konto endgültig löschen
          </Button>
        </form>
      </Sheet>
    </Panel>
  );
}
