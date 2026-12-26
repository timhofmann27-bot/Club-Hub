import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Check, ChevronRight, Eye, EyeOff, Lock, LogOut, X } from 'lucide-react';
import Panel from '../ui/Panel';
import Button, { ButtonLink } from '../ui/Button';
import IconButton from '../ui/IconButton';
import { Input } from '../ui/Field';
import ConfirmModal from '../ConfirmModal';
import { useAuth } from '../../contexts/AuthContext';
import { clearTeam } from '../../lib/teamSelection.ts';
import DeleteAccountPanel from '../profile/DeleteAccountPanel';
import PasskeyPanel from './PasskeyPanel';
import TwoFactorPanel from './TwoFactorPanel';
import GooglePanel, { type GoogleStatus } from './GooglePanel';
import { normalizeLoginIdentifier } from '../../lib/authIdentifiers';
import { getLastWebAuthnUsername, rememberWebAuthnUsername } from '../../lib/webauthnClient';

/**
 * Reiter „Konto“: alles rund ums Anmelden. Name, Bild und „Über mich“
 * liegen im Profil (für alle gleich).
 */
export default function AccountTab() {
  const navigate = useNavigate();
  const { currentUser, logout, refetch } = useAuth();

  const [loginName, setLoginName] = useState('');
  const [savedLoginName, setSavedLoginName] = useState('');
  const [loginNameSaving, setLoginNameSaving] = useState(false);
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);

  useEffect(() => {
    fetch('/api/auth/account')
      .then((r) => (r.ok ? r.json() : null))
      .then((a) => {
        if (!a) return;
        setLoginName(a.username || '');
        setSavedLoginName(a.username || '');
        setTwoFactorEnabled(!!a.twoFactorEnabled);
      })
      .catch((e) => console.warn('Fetch failed: /api/auth/account', e));
  }, []);

  /** Speichert am Konto; wirft mit der Meldung des Servers. */
  const saveAccount = async (body: Record<string, string | undefined>) => {
    const res = await fetch('/api/auth/account', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Fehler beim Speichern');
  };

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

  const saveLoginName = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = normalizeLoginIdentifier(loginName);
    setLoginNameSaving(true);
    try {
      await saveAccount({ username: next });
      setLoginName(next);
      setSavedLoginName(next);
      if (getLastWebAuthnUsername()) rememberWebAuthnUsername(next);
      await refetch();
      toast.success('Anmeldename gespeichert');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoginNameSaving(false);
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
      await saveAccount({ currentPassword: pw.current || undefined, newPassword: pw.next });
      setPw({ current: '', next: '', confirm: '' });
      loadGoogle();
      toast.success(firstPassword ? 'Passwort festgelegt' : 'Passwort geändert. Andere Geräte sind abgemeldet.');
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

      <Panel label="Anmeldename">
        <form onSubmit={saveLoginName} className="space-y-4">
          <Input
            id="settings-username"
            label="Benutzername zum Anmelden"
            hint="Dein angezeigter Name im Team ändert sich dadurch nicht."
            required
            minLength={3}
            maxLength={50}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={loginName}
            onChange={(e) => setLoginName(e.target.value)}
          />
          <Button
            type="submit"
            block
            icon={Check}
            loading={loginNameSaving}
            disabled={loginName.trim().length < 3 || loginName === savedLoginName}
          >
            Speichern
          </Button>
        </form>
      </Panel>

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

      <TwoFactorPanel enabled={twoFactorEnabled} onChange={setTwoFactorEnabled} />

      <Panel label="Sitzung">
        {currentUser && (
          <p className="mb-3 flex items-center justify-between gap-3 text-sm">
            <span className="text-text-dim">Angemeldet als</span>
            <span className="font-semibold text-text">@{savedLoginName || currentUser.username}</span>
          </p>
        )}
        <Button variant="secondary" block icon={LogOut} className="text-danger" onClick={handleLogout}>Abmelden</Button>
      </Panel>

      <LeaveTeamPanel />

      <DeleteAccountPanel />
    </div>
  );
}

/** Team verlassen – für alle, die Mitglied eines Teams sind (Admins zusätzlich unter Verein). */
function LeaveTeamPanel() {
  const { team, teams } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);

  if (!team) return null;

  const leave = async () => {
    setLeaving(true);
    try {
      const res = await fetch('/api/public/teams/leave', { method: 'POST', credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Team konnte nicht verlassen werden');
      clearTeam();
      window.location.assign('/');
    } catch (err: any) {
      toast.error(err.message);
      setLeaving(false);
      setConfirming(false);
    }
  };

  return (
    <Panel label="Team">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-text">{team.name || 'Mein Team'}</p>
          <p className="text-sm text-text-muted">
            {teams.length > 1
              ? `Du bist in ${teams.length} Teams. Beim Verlassen verlierst du nur den Zugang zu diesem Team.`
              : 'Beim Verlassen verlierst du den Zugang zu diesem Team. Dein Konto bleibt bestehen.'}
          </p>
        </div>
        <Button variant="secondary" size="sm" icon={LogOut} className="text-danger" onClick={() => setConfirming(true)}>
          Verlassen
        </Button>
      </div>
      <ConfirmModal
        isOpen={confirming}
        title="Team verlassen?"
        message={`Du verlierst den Zugang zu „${team.name || 'diesem Team'}“. Du kannst später mit einem Einladungs-Code wieder beitreten.`}
        confirmLabel="Verlassen"
        tone="accent"
        onConfirm={() => void leave()}
        onCancel={() => setConfirming(false)}
        pending={leaving}
      />
    </Panel>
  );
}
