import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Key, Lock, User, ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react';
import OnboardingWizard from '../components/OnboardingWizard';
import AuthShell from '../components/AuthShell';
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

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      return toast.error('Passwörter stimmen nicht überein');
    }
    
    setIsLoading(true);
    
    try {
      const res = await fetch('/api/public/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, username, password })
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
          <Button type="submit" variant="primary" size="lg" block iconRight={ArrowRight} loading={isLoading}>
            Profil anlegen
          </Button>
        </form>
      </Panel>

      <ButtonLink to="/login" variant="ghost" size="sm" icon={ArrowLeft} block className="mt-4">
        Zurück zur Anmeldung
      </ButtonLink>
    </AuthShell>
  );
}
