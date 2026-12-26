import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { AtSign, Lock, User, ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react';
import OnboardingWizard from '../components/OnboardingWizard';
import AuthShell from '../components/AuthShell';
import GoogleButton from '../components/GoogleButton';
import { startGoogleLogin, useGoogleEnabled } from '../lib/googleAuthClient';
import Panel from '../components/ui/Panel';
import Button, { ButtonLink } from '../components/ui/Button';
import { Input } from '../components/ui/Field';
import { useAuth } from '../contexts/AuthContext';
import { useInvite } from '../hooks/useInvite';
import { clearSessionToken } from '../lib/sessionToken';

/** Konto anlegen. Mit `?code=` aus einem Einladungs-Link geht es gleich ins Team. */
export default function Register() {
  const [searchParams] = useSearchParams();
  const code = searchParams.get('code')?.trim() || '';
  const { invite, error: inviteError } = useInvite(code);
  const { refetch } = useAuth();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const navigate = useNavigate();
  const googleEnabled = useGoogleEnabled();
  // Rücksprung von Google: Das Google-Konto ist bestätigt, es fehlen nur noch die Namen.
  const [google, setGoogle] = useState<{ email: string | null } | null>(null);
  const cameFromGoogle = searchParams.get('google') === '1';

  useEffect(() => {
    if (!cameFromGoogle) return;
    fetch('/api/public/auth/google/signup')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.pending) {
          setGoogle({ email: d.email ?? null });
          setName((current) => current || d.name || '');
        }
        else toast.error('Die Google-Anmeldung ist abgelaufen. Bitte noch einmal starten.', { id: 'google' });
      })
      .catch(() => toast.error('Netzwerkfehler'));
  }, [cameFromGoogle]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!google && password !== confirmPassword) {
      return toast.error('Passwörter stimmen nicht überein');
    }
    
    setIsLoading(true);
    
    try {
      const res = await fetch(google ? '/api/public/auth/google/register' : '/api/public/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Ungültiger Code: trotzdem ein Konto anlegen, beitreten geht danach.
        body: JSON.stringify({ username, name: name.trim(), code: invite ? code : undefined, password: google ? undefined : password })
      });
      
      if (res.ok) {
        const { status } = await res.json();
        // Eine alte Kopie würde sonst die neue Sitzung überstimmen.
        clearSessionToken();
        await refetch();
        toast.success('Konto angelegt');
        if (status === 'joined') setShowOnboarding(true);
        else navigate('/beitreten', { replace: true });
      } else {
        const data = await res.json();
        toast.error(data.error || 'Registrierung fehlgeschlagen');
      }
    } catch (e) {
      toast.error('Netzwerkfehler');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      eyebrow={invite ? 'Du bist eingeladen' : undefined}
      title="Konto anlegen"
      subtitle={invite ? `Danach bist du ${invite.needsApproval ? 'fast ' : ''}dabei${invite.teamName ? `: ${invite.teamName}` : ''}.` : 'Deinem Team trittst du danach mit einem Link oder Code bei.'}
    >
      <OnboardingWizard
        isOpen={showOnboarding}
        onComplete={() => navigate('/', { replace: true })}
        onClose={() => navigate('/', { replace: true })}
      />

      <Panel padding="lg">
        <form onSubmit={handleRegister} className="space-y-4">
          {google && (
            <div className="rounded-md border border-border bg-surface-muted p-3 text-sm leading-relaxed text-text">
              <p>
                Google-Konto{google.email && <span className="break-all font-semibold"> {google.email}</span>} bestätigt. Es fehlt nur noch, wie du heißt.
              </p>
              <p className="mt-2 text-text-muted">
                Du hast schon ein Konto? Melde dich mit Passwort an und verknüpfe Google unter Einstellungen → Konto.
              </p>
            </div>
          )}
          {inviteError && <p role="alert" className="text-sm text-danger">{inviteError} Dein Konto kannst du trotzdem schon anlegen.</p>}
          <Input
            id="register-name"
            label="Dein Name"
            icon={User}
            required
            maxLength={100}
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="z. B. Max Mustermann"
            hint="So sehen dich die anderen im Team."
          />
          <Input
            id="register-username"
            label="Benutzername"
            icon={AtSign}
            minLength={3}
            maxLength={50}
            hint="Damit meldest du dich an."
            type="text"
            required
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="z. B. max.mustermann"
          />
          {!google && (<>
          <Input
            id="register-password"
            label="Passwort"
            icon={Lock}
            type="password"
            required
            autoComplete="new-password"
            minLength={8}
            hint="Mindestens 8 Zeichen."
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
          <Input
            id="register-confirm"
            label="Passwort wiederholen"
            icon={ShieldCheck}
            type="password"
            required
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            error={confirmPassword && password !== confirmPassword ? 'Die Passwörter stimmen nicht überein.' : undefined}
            placeholder="••••••••"
          />
          </>)}
          <Button type="submit" variant="primary" size="lg" block iconRight={ArrowRight} loading={isLoading} disabled={!!code && !invite && !inviteError}>
            Konto anlegen
          </Button>
          {googleEnabled && !google && (
            <GoogleButton disabled={isLoading} onClick={() => startGoogleLogin({ code: code || undefined })}>
              Mit Google statt Passwort
            </GoogleButton>
          )}
        </form>
      </Panel>

      <ButtonLink to={code ? `/login?code=${encodeURIComponent(code)}` : '/login'} variant="ghost" size="sm" icon={ArrowLeft} block className="mt-4">
        Zurück zur Anmeldung
      </ButtonLink>
    </AuthShell>
  );
}
