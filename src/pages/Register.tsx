import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Key, Lock, User, ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react';
import OnboardingWizard from '../components/OnboardingWizard';
import AuthShell from '../components/AuthShell';
import GoogleButton from '../components/GoogleButton';
import { startGoogleLogin, useGoogleEnabled } from '../lib/googleAuthClient';
import Panel from '../components/ui/Panel';
import Button, { ButtonLink } from '../components/ui/Button';
import { Input } from '../components/ui/Field';

export default function Register() {
  const [searchParams] = useSearchParams();
  const [code, setCode] = useState(searchParams.get('code') || '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const navigate = useNavigate();
  const googleEnabled = useGoogleEnabled();
  // Rücksprung von Google: Konto ist bestätigt, es fehlt nur der Zugangsschlüssel.
  const [google, setGoogle] = useState<{ email: string | null } | null>(null);
  const cameFromGoogle = searchParams.get('google') === '1';

  useEffect(() => {
    if (!cameFromGoogle) return;
    fetch('/api/public/auth/google/signup')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.pending) setGoogle({ email: d.email ?? null });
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
        body: JSON.stringify(google ? { code, username } : { code, username, password })
      });
      
      if (res.ok) {
        toast.success('Profil erfolgreich erstellt!');
        setShowOnboarding(true);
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
      eyebrow="Profil anlegen"
      title="Registrieren"
      subtitle="Mit deinem Zugangsschlüssel legst du dein Profil an."

    >
      <OnboardingWizard
        isOpen={showOnboarding}
        onComplete={() => navigate('/dashboard')}
        onClose={() => navigate('/dashboard')}
      />

      <Panel padding="lg">
        <form onSubmit={handleRegister} className="space-y-4">
          {google && (
            <div className="rounded-md border border-border bg-surface-muted p-3 text-sm leading-relaxed text-text">
              <p>
                Google-Konto{google.email && <span className="break-all font-semibold"> {google.email}</span>} bestätigt. Es ist noch mit keinem Mitglied verknüpft: Gib deinen Zugangsschlüssel ein, um dein Profil anzulegen.
              </p>
              <p className="mt-2 text-text-muted">
                Du hast schon ein Profil? Melde dich mit Passwort an und verknüpfe Google unter Einstellungen → Konto.
              </p>
            </div>
          )}
          <Input
            id="register-code"
            label="Zugangsschlüssel"
            icon={Key}
            type="text"
            required
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            className="font-mono font-bold tracking-[0.2em]"
            placeholder="CODE123"
          />
          <Input
            id="register-username"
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
          <Button type="submit" variant="primary" size="lg" block iconRight={ArrowRight} loading={isLoading}>
            Profil anlegen
          </Button>
          {googleEnabled && !google && (
            <GoogleButton disabled={isLoading} onClick={() => startGoogleLogin({ code: code.trim() })}>
              Mit Google statt Passwort
            </GoogleButton>
          )}
        </form>
      </Panel>

      <ButtonLink to="/login" variant="ghost" size="sm" icon={ArrowLeft} block className="mt-4">
        Zurück zur Anmeldung
      </ButtonLink>
    </AuthShell>
  );
}
