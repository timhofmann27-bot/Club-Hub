import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { UserPlus, ArrowLeft, User, CheckCircle } from 'lucide-react';
import AuthShell from '../components/AuthShell';
import Panel from '../components/ui/Panel';
import Button, { ButtonLink } from '../components/ui/Button';
import { Input } from '../components/ui/Field';

export default function RegisterRequest() {
  const [name, setName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    
    try {
      const res = await fetch('/api/public/registration-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      });
      
      if (res.ok) {
        setIsSuccess(true);
        toast.success('Anfrage gesendet');
      } else {
        const data = await res.json();
        toast.error(data.error || 'Fehler beim Senden');
      }
    } catch (e) {
      toast.error('Netzwerkfehler');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      eyebrow="Zugang anfragen"
      title={isSuccess ? 'Anfrage gesendet' : 'Mitmachen'}
      subtitle={isSuccess ? undefined : 'Beantrage deinen persönlichen Zugangsschlüssel. Die Orga prüft deine Anfrage.'}

    >
      {isSuccess ? (
        <Panel tone="success" bar="success" padding="lg">
          <div className="flex items-start gap-3">
            <CheckCircle className="mt-0.5 h-6 w-6 shrink-0 text-success" aria-hidden="true" />
            <p className="text-[0.9375rem] leading-relaxed text-text">
              Deine Anfrage wird geprüft. Sobald sie freigegeben ist, bekommst du deinen Zugangsschlüssel und kannst dich registrieren.
            </p>
          </div>
          <ButtonLink to="/login" variant="primary" size="lg" block className="mt-4" icon={ArrowLeft}>
            Zur Anmeldung
          </ButtonLink>
        </Panel>
      ) : (
        <>
          <Panel padding="lg">
            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                id="request-name"
                label="Vor- und Nachname"
                icon={User}
                type="text"
                required
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Max Mustermann"
              />
              <Button type="submit" variant="primary" size="lg" block icon={UserPlus} loading={isLoading}>
                Anfrage senden
              </Button>
            </form>
          </Panel>
          <ButtonLink to="/login" variant="ghost" size="sm" icon={ArrowLeft} block className="mt-4">
            Zurück zur Anmeldung
          </ButtonLink>
        </>
      )}
    </AuthShell>
  );
}
