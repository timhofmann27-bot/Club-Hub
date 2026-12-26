import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Check, ChevronRight, Eye, EyeOff, Lock, LogOut, X } from 'lucide-react';
import Panel from '../ui/Panel';
import Button, { ButtonLink } from '../ui/Button';
import IconButton from '../ui/IconButton';
import { Input } from '../ui/Field';
import { useAuth } from '../../contexts/AuthContext';
import DeleteAccountPanel from '../profile/DeleteAccountPanel';
import PasskeyPanel from './PasskeyPanel';
import TwoFactorPanel from './TwoFactorPanel';
import GooglePanel, { type GoogleStatus } from './GooglePanel';
import { safeGetItem, safeSetItem } from '../../lib/storage';

/**
 * Reiter „Konto“: alles rund ums Anmelden. Name, Bild und „Über mich“
 * liegen im Profil (für alle gleich).
 */
export default function AccountTab() {
  const navigate = useNavigate();
  const { isAdmin, currentUser, logout } = useAuth();

  // Admin-Anmeldename (admin_users.username) – der Server verlangt ihn auch beim Passwortwechsel.
  const [adminUsername, setAdminUsername] = useState('');
  const [savedAdminUsername, setSavedAdminUsername] = useState('');
  const [usernameSaving, setUsernameSaving] = useState(false);
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    fetch('/api/admin/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        if (!s) return;
        setAdminUsername(s.username || '');
        setSavedAdminUsername(s.username || '');
        setTwoFactorEnabled(!!s.twoFactorEnabled);
      })
      .catch((e) => console.warn('Fetch failed: /api/admin/settings', e));
  }, [isAdmin]);

  // null = kein Mitgliedsprofil oder noch nicht geladen
  const [google, setGoogle] = useState<GoogleStatus | null>(null);
  const loadGoogle = useCallback(() => {
    fetch('/api/public/auth/google/status')
      .then((r) => (r.ok ? r.json() : null))
      .then(setGoogle)
      .catch(() => setGoogle(null));
  }, []);
  useEffect(loadGoogle, [loadGoogle]);
  // Reine Google-Konten legen ihr erstes Passwort ohne „Aktuelles Passwort“ fest.
  const firstPassword = !!google?.linked && !google.hasPassword;

  const saveAdminUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    setUsernameSaving(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: adminUsername }),
      });
      if (res.status === 401 || res.status === 403) { toast.error('Keine Admin-Berechtigung'); return; }
      if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || 'Fehler'); }
      setSavedAdminUsername(adminUsername);
      toast.success('Anmeldename gespeichert');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setUsernameSaving(false);
    }
  };

  // Passwort
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [visible, setVisible] = useState({ current: false, next: false, confirm: false });
  const [pwSaving, setPwSaving] = useState(false);
  const pwReqs = {
    length: pw.next.length >= 8,
    upper: /[A-Z]/.test(pw.next),
    lower: /[a-z]/.test(pw.next),
    number: /[0-9]/.test(pw.next),
    match: pw.next.length > 0 && pw.next === pw.confirm,
  };
  const pwValid = Object.values(pwReqs).every(Boolean);

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwValid || (!pw.current && !firstPassword)) return;
    setPwSaving(true);
    try {
      const passwords = { currentPassword: pw.current || undefined, newPassword: pw.next, confirmPassword: pw.confirm };
      // Mitglieder: nicht gesendete Profilfelder bleiben serverseitig unverändert.
      const res = await fetch(isAdmin ? '/api/admin/settings' : '/api/public/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isAdmin ? { username: savedAdminUsername, ...passwords } : passwords),
      });
      if (res.status === 401 || res.status === 403) { toast.error('Keine Berechtigung'); return; }
      if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || 'Fehler'); }
      // Der Server ersetzt die Sitzung; eine alte Bearer-Kopie wäre jetzt gesperrt.
      const data = await res.json().catch(() => ({}));
      if (data.token && safeGetItem('vereinsrunde_person_token')) safeSetItem('vereinsrunde_person_token', data.token);
      setPw({ current: '', next: '', confirm: '' });
      loadGoogle();
      toast.success(firstPassword ? 'Passwort festgelegt' : 'Passwort geändert');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setPwSaving(false);
    }
  };

  const handleLogout = async () => {
    // Über den Context, nicht per eigenem fetch: nur dort werden auch die
    // localStorage-Token, der Service Worker und die Caches abgeräumt.
    await logout();
    navigate('/login');
  };

  return (
    <div className="space-y-4">
      <Panel padding="sm">
        <ButtonLink
          to="/profil"
          variant="ghost"
          block
          iconRight={ChevronRight}
          className="justify-between normal-case tracking-normal"
        >
          Name, Bild & Über mich im Profil bearbeiten
        </ButtonLink>
      </Panel>

      {isAdmin && (
        <Panel label="Admin-Anmeldename">
          <form onSubmit={saveAdminUsername} className="space-y-4">
            <Input
              id="settings-username"
              label="Benutzername für die Verwaltungs-Anmeldung"
              required
              autoComplete="username"
              value={adminUsername}
              onChange={(e) => setAdminUsername(e.target.value)}
            />
            <Button
              type="submit"
              block
              icon={Check}
              loading={usernameSaving}
              disabled={!adminUsername.trim() || adminUsername === savedAdminUsername}
            >
              Speichern
            </Button>
          </form>
        </Panel>
      )}

      <Panel label={firstPassword ? 'Passwort festlegen' : 'Passwort ändern'}>
        <form onSubmit={savePassword} className="space-y-4">
          {([
            { label: 'Aktuelles Passwort', field: 'current', ac: 'current-password' },
            { label: 'Neues Passwort', field: 'next', ac: 'new-password' },
            { label: 'Neues Passwort bestätigen', field: 'confirm', ac: 'new-password' },
          ] as const).filter(({ field }) => field !== 'current' || !firstPassword).map(({ label, field, ac }) => (
            <div key={field} className="relative">
              <Input
                id={`settings-pw-${field}`}
                label={label}
                type={visible[field] ? 'text' : 'password'}
                autoComplete={ac}
                required
                value={pw[field]}
                onChange={(e) => setPw((p) => ({ ...p, [field]: e.target.value }))}
                placeholder="••••••••"
                className="pr-12"
              />
              <IconButton
                icon={visible[field] ? EyeOff : Eye}
                label={visible[field] ? 'Passwort verbergen' : 'Passwort anzeigen'}
                className="absolute bottom-0 right-0"
                onClick={() => setVisible((v) => ({ ...v, [field]: !v[field] }))}
              />
            </div>
          ))}
          {pw.next.length > 0 && (
            <ul className="grid grid-cols-2 gap-1.5">
              {[
                { met: pwReqs.length, text: 'Mind. 8 Zeichen' },
                { met: pwReqs.upper, text: 'Großbuchstabe' },
                { met: pwReqs.lower, text: 'Kleinbuchstabe' },
                { met: pwReqs.number, text: 'Zahl' },
                { met: pwReqs.match, text: 'Passwörter gleich' },
              ].map(({ met, text }) => (
                <li key={text} className={`flex items-center gap-2 text-xs ${met ? 'text-success' : 'text-text-dim'}`}>
                  {met ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <X className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />}
                  {text}
                </li>
              ))}
            </ul>
          )}
          <Button type="submit" block icon={Lock} loading={pwSaving} disabled={!pwValid || (!pw.current && !firstPassword)}>{firstPassword ? 'Passwort festlegen' : 'Passwort ändern'}</Button>
        </form>
      </Panel>

      <GooglePanel status={google} onChange={loadGoogle} />

      <PasskeyPanel />

      {isAdmin && <TwoFactorPanel enabled={twoFactorEnabled} onChange={setTwoFactorEnabled} />}

      <Panel label="Sitzung">
        {currentUser && (
          <p className="mb-3 flex items-center justify-between gap-3 text-sm">
            <span className="text-text-dim">Angemeldet als</span>
            <span className="font-semibold text-text">@{currentUser.username}</span>
          </p>
        )}
        <Button variant="secondary" block icon={LogOut} className="text-danger" onClick={handleLogout}>Abmelden</Button>
      </Panel>

      <DeleteAccountPanel />
    </div>
  );
}
