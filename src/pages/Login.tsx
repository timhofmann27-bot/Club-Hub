import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Lock, User, ArrowRight, Fingerprint, KeyRound } from 'lucide-react';
import AuthShell from '../components/AuthShell';
import GoogleButton from '../components/GoogleButton';
import { GOOGLE_RESULT_TEXT, startGoogleLogin, useGoogleEnabled } from '../lib/googleAuthClient';
import Panel from '../components/ui/Panel';
import Button, { ButtonLink } from '../components/ui/Button';
import { Input } from '../components/ui/Field';
import { getLastWebAuthnUsername, isWebAuthnAvailable, loginWithPasskey, registerPasskey, rememberWebAuthnUsername } from '../lib/webauthnClient';
import { useAuth } from '../contexts/AuthContext';
import { storeSessionToken } from '../lib/sessionToken';
import { normalizeLoginIdentifier } from '../lib/authIdentifiers';

export default function Login() {
  const { refetch } = useAuth();
  const [searchParams] = useSearchParams();
  const googleEnabled = useGoogleEnabled();
  const googleResult = searchParams.get('google');
  // Von einem Einladungs-Link: nach dem Anmelden dort weiter.
  const inviteCode = searchParams.get('code');
  const [username, setUsername] = useState(searchParams.get('username') || '');
  const [password, setPassword] = useState('');
  const [temp2faToken, setTemp2faToken] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [passkeyAvailable, setPasskeyAvailable] = useState(false);
  const [recoveryView, setRecoveryView] = useState<'login' | 'request' | 'complete'>('login');
  const [recoveryError, setRecoveryError] = useState('');
  const [requestAcknowledged, setRequestAcknowledged] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const postRecovery = (path: 'request' | 'complete', payload: Record<string, string>) => {
    // Both Vite entries install the same fetch interceptor, which bootstraps
    // the CSRF cookie when a cached login page was served offline.
    const csrfToken = document.cookie.split('; ').find((c) => c.startsWith('csrf_token='))?.split('=')[1];
    return fetch(`/api/password-reset/${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(csrfToken ? { 'X-CSRF-Token': decodeURIComponent(csrfToken) } : {}),
      },
      body: JSON.stringify(payload),
    });
  };

  const handleResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    const cleanUsername = normalizeLoginIdentifier(username);
    if (!cleanUsername) { setRecoveryError('Bitte Benutzername eingeben.'); return; }
    setUsername(cleanUsername);
    setRecoveryError('');
    setIsLoading(true);
    try {
      const res = await postRecovery('request', { username: cleanUsername });
      if (!res.ok) {
        setRecoveryError(res.status === 429 ? 'Zu viele Anfragen. Bitte später erneut versuchen.' : 'Anfrage konnte nicht gesendet werden. Bitte später erneut versuchen.');
        return;
      }
      // Same response for known and unknown accounts; never reveal existence.
      setRequestAcknowledged(true);
    } catch {
      setRecoveryError('Netzwerkfehler. Bitte Verbindung prüfen und erneut versuchen.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    const cleanUsername = normalizeLoginIdentifier(username);
    if (!cleanUsername || !resetCode.trim()) { setRecoveryError('Benutzername und Einmalcode eingeben.'); return; }
    if (newPassword !== confirmPassword) { setRecoveryError('Die Passwörter stimmen nicht überein.'); return; }
    setRecoveryError('');
    setIsLoading(true);
    try {
      const res = await postRecovery('complete', { username: cleanUsername, code: resetCode.trim(), newPassword });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setRecoveryError(res.status === 429 ? 'Zu viele Versuche. Bitte später erneut versuchen.' : (typeof data.error === 'string' ? data.error : 'Code ungültig oder abgelaufen. Bitte erneut versuchen.'));
        return;
      }
      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');
      setPassword('');
      setRequestAcknowledged(false);
      setRecoveryView('login');
      toast.success('Passwort geändert. Bitte neu anmelden.');
    } catch {
      setRecoveryError('Netzwerkfehler. Bitte Verbindung prüfen und erneut versuchen.');
    } finally {
      setIsLoading(false);
    }
  };

  const postLoginRedirect = (): void => {
    // Voll-Seiten-Ladung in den Haupt-Bundle: Der schlanke Login-Entry hat
    // keine weiteren Routen — nach erfolgreichem Login lädt der Browser die
    // App-Shell mit der frischen Session.
    window.location.href = inviteCode ? `/beitreten/${encodeURIComponent(inviteCode)}`
      : searchParams.get('weiter') === 'konto-loeschen' ? '/einstellungen?tab=konto' : '/';
  };

  useEffect(() => {
    const userParam = searchParams.get('username');
    if (userParam) setUsername(userParam);
    else if (!username) setUsername(getLastWebAuthnUsername());
  }, [searchParams]);

  useEffect(() => {
    isWebAuthnAvailable().then(setPasskeyAvailable).catch(() => setPasskeyAvailable(false));
  }, []);

  const offerPasskeyEnrollment = async (currentUsername: string) => {
    if (!passkeyAvailable) return;
    rememberWebAuthnUsername(currentUsername);
    const shouldEnroll = window.confirm('Fingerabdruck/Passkey für diesen Account aktivieren?');
    if (!shouldEnroll) return;
    try {
      await registerPasskey('Fingerabdruck / Passkey');
      toast.success('Fingerabdruck aktiviert ✓');
    } catch (error: any) {
      console.error('[WebAuthn register] failed:', error);
      const code = error?.code || error?.name || 'Unbekannt';
      const msg = error?.message || 'Fingerabdruck konnte nicht aktiviert werden';
      toast.error(`Fingerabdruck-Fehler (${code}): ${msg}`);
    }
  };

  const handlePasskeyLogin = async () => {
    const loginName = normalizeLoginIdentifier(username || getLastWebAuthnUsername());
    if (!loginName) {
      toast.error('Bitte zuerst Benutzername eingeben');
      return;
    }
    setUsername(loginName);
    setIsLoading(true);
    try {
      const data = await loginWithPasskey(loginName);
      if (data.token) storeSessionToken(data.token);
      await refetch();
      toast.success('Mit Fingerabdruck angemeldet');
      postLoginRedirect();
    } catch (error: any) {
      toast.error(error?.message || 'Fingerabdruck-Login fehlgeschlagen');
    } finally {
      setIsLoading(false);
    }
  };

  /** Nach Passwort bzw. 2FA-Code: Sitzung merken und in die App wechseln. */
  const finishLogin = async ({ token, hasTeam }: { token?: string; hasTeam?: boolean }) => {
    if (token) storeSessionToken(token);
    await refetch();
    // Ohne Team kommt erst der Beitritt; Fingerabdruck geht danach in den Einstellungen.
    if (hasTeam !== false) await offerPasskeyEnrollment(normalizeLoginIdentifier(username || getLastWebAuthnUsername()));
    toast.success('Erfolgreich angemeldet');
    postLoginRedirect();
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = normalizeLoginIdentifier(username);
    setUsername(cleanUsername);
    setIsLoading(true);
    try {
      // CSRF-Header ergänzt der fetch-Interceptor.
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUsername, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) toast.error(data.error || 'Anmeldung fehlgeschlagen.');
      else if (data.twoFactorRequired) {
        setTemp2faToken(data.tempToken);
        toast.success('Code aus der Authenticator-App erforderlich');
      } else await finishLogin(data);
    } catch {
      toast.error('Netzwerkfehler');
    } finally {
      setIsLoading(false);
    }
  };

  const handle2faSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/login/2fa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: totpCode, tempToken: temp2faToken }),
      });

      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        await finishLogin(data);
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Verifizierung fehlgeschlagen');
      }
    } catch (e) {
      toast.error('Netzwerkfehler');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell title="Anmeldung" showOverview>
      <Panel padding="lg" className="sm:p-6">
        {recoveryView !== 'login' ? (
          <div className="space-y-4">
            <h2 className="font-display text-lg font-bold text-text">{recoveryView === 'request' ? 'Passwort vergessen?' : 'Passwort zurücksetzen'}</h2>
            {requestAcknowledged && recoveryView === 'request' && (
              <p role="status" className="rounded-md border border-border bg-surface-muted p-3 text-sm text-text">
                Falls es ein Konto mit diesem Benutzernamen gibt, erhält die Verwaltung eine Anfrage. Nach Freigabe bekommst du den Einmalcode direkt von der Verwaltung. Es wird keine automatische Nachricht versendet.
              </p>
            )}
            {recoveryError && <p role="alert" className="text-sm text-danger">{recoveryError}</p>}
            {recoveryView === 'request' ? (
              <form onSubmit={handleResetRequest} className="space-y-4">
                <Input id="reset-username" label="Benutzername" icon={User} required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  value={username} onChange={(e) => setUsername(e.target.value)} />
                <Button type="submit" variant="primary" block loading={isLoading}>Anfrage senden</Button>
              </form>
            ) : (
              <form onSubmit={handleResetComplete} className="space-y-4">
                <Input id="complete-username" label="Benutzername" icon={User} required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  value={username} onChange={(e) => setUsername(e.target.value)} />
                <Input id="reset-code" label="Einmalcode von der Verwaltung" icon={KeyRound} required autoComplete="one-time-code" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  value={resetCode} onChange={(e) => setResetCode(e.target.value)} />
                <Input id="reset-password" label="Neues Passwort" icon={Lock} type="password" required minLength={12} maxLength={100} autoComplete="new-password"
                  hint="Mindestens 12 Zeichen, mit Groß- und Kleinbuchstaben, Zahl und Sonderzeichen." value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
                <Input id="reset-password-confirm" label="Neues Passwort bestätigen" icon={Lock} type="password" required autoComplete="new-password"
                  value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
                <Button type="submit" variant="primary" block loading={isLoading}>Passwort ändern</Button>
              </form>
            )}
            <Button variant="ghost" block disabled={isLoading} onClick={() => {
              setRecoveryError('');
              if (recoveryView === 'request') { setRecoveryView('complete'); setRequestAcknowledged(false); }
              else { setRecoveryView('request'); setResetCode(''); setNewPassword(''); setConfirmPassword(''); }
            }}>{recoveryView === 'request' ? 'Ich habe einen Einmalcode' : 'Neue Anfrage stellen'}</Button>
            <Button variant="ghost" block disabled={isLoading} onClick={() => {
              setRecoveryView('login'); setRecoveryError(''); setRequestAcknowledged(false);
              setResetCode(''); setNewPassword(''); setConfirmPassword('');
            }}>Zurück zur Anmeldung</Button>
          </div>
        ) : temp2faToken ? (
          <form onSubmit={handle2faSubmit} className="space-y-4">
            <p className="text-[0.9375rem] leading-relaxed text-text-muted">
              Gib den 6-stelligen Code aus deiner Authenticator-App ein, um dich zu bestätigen.
            </p>
            <Input
              id="login-totp"
              label="Sicherheitscode"
              icon={KeyRound}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              required
              autoFocus
              autoComplete="one-time-code"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="font-mono text-lg font-bold tracking-[0.5em]"
              placeholder="000000"
            />
            <Button type="submit" variant="primary" size="lg" block iconRight={ArrowRight} loading={isLoading} disabled={totpCode.length !== 6}>
              Code bestätigen
            </Button>
            <Button
              variant="ghost"
              block
              onClick={() => {
                setTemp2faToken(null);
                setTotpCode('');
              }}
            >
              Abbrechen
            </Button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            {googleResult && (
              <p role="alert" className="rounded-md border border-border bg-surface-muted p-3 text-sm text-text">
                {GOOGLE_RESULT_TEXT[googleResult] ?? GOOGLE_RESULT_TEXT.fehler}
              </p>
            )}
            <Input
              id="login-user"
              label="Benutzername"
              icon={User}
              type="text"
              required
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Benutzername"
            />
            <Input
              id="login-pass"
              label="Passwort"
              icon={Lock}
              type="password"
              required
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />

            <Button type="submit" variant="primary" size="lg" block iconRight={ArrowRight} loading={isLoading}>
              Anmelden
            </Button>
            <Button variant="ghost" block onClick={() => { setRecoveryError(''); setRecoveryView('request'); }}>
              Passwort vergessen?
            </Button>

            {passkeyAvailable && (
              <Button variant="outline" size="lg" block icon={Fingerprint} onClick={handlePasskeyLogin} disabled={isLoading}>
                Mit Fingerabdruck anmelden
              </Button>
            )}

            {googleEnabled && (
              <GoogleButton disabled={isLoading} onClick={() => startGoogleLogin({ code: inviteCode ?? undefined, weiter: searchParams.get('weiter') })}>
                Mit Google anmelden
              </GoogleButton>
            )}
          </form>
        )}
      </Panel>

      <div className="mt-6">
        <p className="bc-label mb-3">Noch kein Konto</p>
        <ButtonLink to={inviteCode ? `/register?code=${encodeURIComponent(inviteCode)}` : "/register"} variant="secondary" block>
          Konto anlegen
        </ButtonLink>
        <ButtonLink to="/datenschutz" variant="ghost" size="sm" block className="mt-3">
          Datenschutzerklärung
        </ButtonLink>
        <ButtonLink to="/download" variant="ghost" size="sm" block className="mt-1">
          Android-App herunterladen
        </ButtonLink>
      </div>
    </AuthShell>
  );
}
