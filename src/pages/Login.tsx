import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Lock, User, ArrowRight, Shield, Fingerprint, KeyRound } from 'lucide-react';
import AuthShell from '../components/AuthShell';
import Panel from '../components/ui/Panel';
import Button, { ButtonLink } from '../components/ui/Button';
import { Input } from '../components/ui/Field';
import { cn } from '../lib/utils';
import { getLastWebAuthnUsername, isWebAuthnAvailable, loginWithPasskey, registerPasskey, rememberWebAuthnUsername } from '../lib/webauthnClient';
import { useAuth } from '../contexts/AuthContext';
import { safeGetItem, safeRemoveItem, safeSetItem } from '../lib/storage';
import { normalizeLoginIdentifier, resolvePreferredLoginMode, type LoginMode } from '../lib/authIdentifiers';

const LOGIN_MODE_STORAGE_KEY = 'jt_orga_login_mode';

export default function Login() {
  const { refetch } = useAuth();
  const [searchParams] = useSearchParams();
  const [username, setUsername] = useState(searchParams.get('username') || '');
  const [password, setPassword] = useState('');
  const [temp2faToken, setTemp2faToken] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [loginMode, setLoginMode] = useState<LoginMode>(() => resolvePreferredLoginMode(safeGetItem(LOGIN_MODE_STORAGE_KEY)));
  const [passkeyAvailable, setPasskeyAvailable] = useState(false);
  const [recoveryView, setRecoveryView] = useState<'login' | 'request' | 'complete'>('login');
  const [recoveryError, setRecoveryError] = useState('');
  const [requestAcknowledged, setRequestAcknowledged] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const selectLoginMode = (mode: LoginMode) => {
    if (isLoading) return;
    setLoginMode(mode);
    setRecoveryError('');
    setRequestAcknowledged(false);
    setResetCode('');
    setNewPassword('');
    setConfirmPassword('');
    safeSetItem(LOGIN_MODE_STORAGE_KEY, mode);
  };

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
      const res = await postRecovery('request', { mode: loginMode, username: cleanUsername });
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
      const res = await postRecovery('complete', { mode: loginMode, username: cleanUsername, code: resetCode.trim(), newPassword });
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

  const rememberSuccessfulSession = (mode: LoginMode, token?: string) => {
    const activeTokenKey = mode === 'admin' ? 'vereinsrunde_admin_token' : 'vereinsrunde_person_token';
    const staleTokenKey = mode === 'admin' ? 'vereinsrunde_person_token' : 'vereinsrunde_admin_token';
    safeRemoveItem(staleTokenKey);
    if (token) safeSetItem(activeTokenKey, token);
    safeSetItem(LOGIN_MODE_STORAGE_KEY, mode);
  };

  const postLoginRedirect = (): void => {
    // Voll-Seiten-Ladung in den Haupt-Bundle: Der schlanke Login-Entry hat
    // keine weiteren Routen — nach erfolgreichem Login lädt der Browser die
    // App-Shell mit der frischen Session.
    window.location.href = searchParams.get('weiter') === 'konto-loeschen' ? '/einstellungen?tab=konto' : '/';
  };

  useEffect(() => {
    const userParam = searchParams.get('username');
    if (userParam) setUsername(userParam);
    else if (!username) setUsername(getLastWebAuthnUsername());
  }, [searchParams]);

  useEffect(() => {
    isWebAuthnAvailable().then(setPasskeyAvailable).catch(() => setPasskeyAvailable(false));
  }, []);

  // Google Identity Services (member sign-in)
  useEffect(() => {
    // Disable Google GSI inside native Capacitor app wrapper, as WebViews block GSI OAuth
    const isCapacitor = !!(window as any).Capacitor;
    if (isCapacitor) return;

    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId) return;

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    document.body.appendChild(script);

    script.onload = () => {
      const win = window as any;
      if (win.google?.accounts?.id) {
        win.google.accounts.id.initialize({
          client_id: clientId,
          callback: handleGoogleResponse,
          auto_select: false,
        });
        win.google.accounts.id.renderButton(
          document.getElementById('google-signin-button'),
          { theme: 'filled_black', size: 'large', width: '100%', shape: 'pill', text: 'signin_with', logo_alignment: 'center' }
        );
      }
    };

    return () => {
      if (document.body.contains(script)) document.body.removeChild(script);
    };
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
      const data = await loginWithPasskey(loginName, loginMode);
      const returnedMode: LoginMode = data.role === 'admin' ? 'admin' : 'member';
      if (returnedMode !== loginMode) {
        throw new Error('Der Passkey gehört nicht zum ausgewählten Kontotyp.');
      }
      rememberSuccessfulSession(returnedMode, data.token);
      await refetch();
      toast.success('Mit Fingerabdruck angemeldet');
      postLoginRedirect();
    } catch (error: any) {
      toast.error(error?.message || 'Fingerabdruck-Login fehlgeschlagen');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleResponse = async (response: any) => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/public/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: response.credential }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        rememberSuccessfulSession('member', data.token);
        await offerPasskeyEnrollment(normalizeLoginIdentifier(username));
        await refetch();
        toast.success('Erfolgreich angemeldet');
        postLoginRedirect();
      } else {
        const data = await res.json();
        toast.error(data.error || 'Google Login fehlgeschlagen');
      }
    } catch (e) {
      toast.error('Netzwerkfehler');
    } finally {
      setIsLoading(false);
    }
  };

  // Login endpoint constants — explicit, no auto-fallback (privilege escalation prevention)
  const ADMIN_LOGIN_ENDPOINT = '/api/auth/login';
  const MEMBER_LOGIN_ENDPOINT = '/api/public/login';

  const performLogin = async (endpoint: string) => {
    // CSRF: server requires X-CSRF-Token header on all state-changing requests.
    // Token is set as a non-httpOnly cookie by the server on first GET; read it here.
    const csrfToken = document.cookie
      .split('; ')
      .find((c) => c.startsWith('csrf_token='))
      ?.split('=')[1];
    const cleanUsername = normalizeLoginIdentifier(username);
    setUsername(cleanUsername);

    const res = await fetch(endpoint, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
      },
      body: JSON.stringify({ username: cleanUsername, password }),
    });
    return res;
  };

  // Admin-only login — never falls back to member endpoint
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const res = await performLogin(ADMIN_LOGIN_ENDPOINT);

      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.twoFactorRequired) {
          setTemp2faToken(data.tempToken);
          toast.success('Code aus der Authenticator-App erforderlich');
          setIsLoading(false);
          return;
        }
        rememberSuccessfulSession('admin', data.token);
        await offerPasskeyEnrollment(normalizeLoginIdentifier(username));
        await refetch();
        toast.success('Erfolgreich angemeldet');
        postLoginRedirect();
        return;
      }

      // KEIN automatischer Fallback zu /api/public/login — Member muss explizit
      // den "Als Mitglied anmelden"-Button klicken.
      const data = await res.json().catch(() => ({}));
      toast.error(`${data.error || 'Anmeldung fehlgeschlagen.'} Kontotyp prüfen: Oben „Mitglied“ wählen, falls du kein Verwaltungskonto hast.`);
      setIsLoading(false);
    } catch (e) {
      toast.error('Netzwerkfehler');
      setIsLoading(false);
    }
  };

  // Member-only login — ruft NUR /api/public/login auf, niemals /api/auth/login
  const handleMemberLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const res = await performLogin(MEMBER_LOGIN_ENDPOINT);

      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        rememberSuccessfulSession('member', data.token);
        await refetch();
        await offerPasskeyEnrollment(normalizeLoginIdentifier(username));
        toast.success('Erfolgreich angemeldet');
        postLoginRedirect();
        return;
      }

      const data = await res.json().catch(() => ({}));
      toast.error(`${data.error || 'Anmeldung fehlgeschlagen.'} Kontotyp prüfen: Oben „Verwaltung“ wählen, falls du ein Verwaltungskonto nutzt.`);
      setIsLoading(false);
    } catch (e) {
      toast.error('Netzwerkfehler');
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
        rememberSuccessfulSession('admin', data.token);
        await offerPasskeyEnrollment(normalizeLoginIdentifier(username || getLastWebAuthnUsername()));
        await refetch();
        toast.success('Erfolgreich angemeldet');
        postLoginRedirect();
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

  const modes: { id: LoginMode; label: string; icon: typeof User }[] = [
    { id: 'member', label: 'Mitglied', icon: User },
    { id: 'admin', label: 'Verwaltung', icon: Shield },
  ];

  return (
    <AuthShell title="Anmeldung" showOverview>
      <Panel padding="lg" className="sm:p-6">
        {recoveryView !== 'login' ? (
          <div className="space-y-4">
            <h2 className="font-display text-lg font-bold text-text">{recoveryView === 'request' ? 'Passwort vergessen?' : 'Passwort zurücksetzen'}</h2>
            <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-surface-muted p-1" role="group" aria-label="Kontotyp auswählen">
              {modes.map((m) => (
                <button key={m.id} type="button" disabled={isLoading} aria-pressed={loginMode === m.id}
                  onClick={() => selectLoginMode(m.id)}
                  className={cn('min-h-11 rounded-sm px-3 text-sm font-semibold', loginMode === m.id ? 'bg-accent text-accent-foreground' : 'text-text-dim hover:text-text')}>
                  {m.label}
                </button>
              ))}
            </div>
            <p className="text-sm text-text-muted">Wähle das Konto, dessen Passwort du zurücksetzen möchtest. Verwaltung und Mitglied sind getrennte Konten.</p>
            {requestAcknowledged && recoveryView === 'request' && (
              <p role="status" className="rounded-md border border-border bg-surface-muted p-3 text-sm text-text">
                Falls für diesen Kontotyp und Benutzernamen ein Konto besteht, erhält die Verwaltung eine Anfrage. Nach Freigabe bekommst du den Einmalcode direkt von der Verwaltung. Es wird keine automatische Nachricht versendet.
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
          <form onSubmit={loginMode === 'admin' ? handleLogin : handleMemberLogin} className="space-y-4">
            {/* Kontotyp: zwei Schalter (aria-pressed) in der Optik der segmentierten Tabs */}
            <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-surface-muted p-1" role="group" aria-label="Kontotyp auswählen">
              {modes.map((m) => {
                const active = loginMode === m.id;
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => selectLoginMode(m.id)}
                    aria-pressed={active}
                    className={cn(
                      'flex min-h-11 items-center justify-center gap-1.5 rounded-sm px-3 text-sm font-semibold tracking-[0.08em] transition-colors',
                      'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                      active ? 'bg-accent text-accent-foreground' : 'text-text-dim hover:bg-surface-elevated hover:text-text',
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {m.label}
                  </button>
                );
              })}
            </div>
            <p className="text-sm leading-relaxed text-text-dim">
              {loginMode === 'admin' ? 'Verwaltungskonto. Kein Wechsel zum Mitgliederkonto.' : 'Mitgliederkonto. Kein Wechsel zum Verwaltungskonto.'}
            </p>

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
              {loginMode === 'admin' ? 'Als Verwaltung anmelden' : 'Als Mitglied anmelden'}
            </Button>
            <Button variant="ghost" block onClick={() => { setRecoveryError(''); setRecoveryView('request'); }}>
              Passwort vergessen?
            </Button>

            {passkeyAvailable && (
              <Button variant="outline" size="lg" block icon={Fingerprint} onClick={handlePasskeyLogin} disabled={isLoading}>
                Mit Fingerabdruck anmelden
              </Button>
            )}

            {/* Google Sign-in Container */}
            <div className="flex justify-center">
              <div id="google-signin-button" className="w-full"></div>
            </div>
          </form>
        )}
      </Panel>

      <div className="mt-6">
        <p className="bc-label mb-3">Noch kein Konto</p>
        <div className="grid gap-2 min-[420px]:grid-cols-2">
          <ButtonLink to="/register-request" variant="secondary">
            Zugang anfragen
          </ButtonLink>
          <ButtonLink to="/register" variant="secondary">
            Registrieren
          </ButtonLink>
        </div>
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
