import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowRight, Clock, KeyRound, LogOut, RefreshCw, User, UserPlus } from 'lucide-react';
import AuthShell from '../components/AuthShell';
import GoogleButton from '../components/GoogleButton';
import OnboardingWizard from '../components/OnboardingWizard';
import DeleteAccountPanel from '../components/profile/DeleteAccountPanel';
import Panel from '../components/ui/Panel';
import Button, { ButtonLink } from '../components/ui/Button';
import { Input } from '../components/ui/Field';
import { useAuth } from '../contexts/AuthContext';
import { startGoogleLogin, useGoogleEnabled } from '../lib/googleAuthClient';
import { useInvite } from '../hooks/useInvite';
import { storeTeam } from '../lib/teamSelection.ts';
import { CreateTeamForm } from './CreateTeamPage';

/** Code aus einem eingefügten Code oder ganzen Link holen. */
function extractCode(value: string): string {
  return value.trim().split(/[/=]/).filter(Boolean).pop() || '';
}

/**
 * /beitreten/<code> – Einladungs-Link vom Trainer, auch für Mitglieder,
 * die einem weiteren Team beitreten wollen (Konto bleibt dasselbe).
 * /beitreten – Startseite für ein Konto ohne Team: Code eintippen, Stand
 * der Anfrage. Angemeldete Mitglieder geben hier einen weiteren Code ein.
 */
export default function JoinTeam() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const { currentUser, account, loading, refetch } = useAuth();
  const { invite, error } = useInvite(code);
  const [welcome, setWelcome] = useState(false);

  if (welcome) {
    const enter = () => navigate('/', { replace: true });
    return <OnboardingWizard isOpen onComplete={enter} onClose={enter} />;
  }
  if (loading || (code && !invite && !error)) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-surface" role="status" aria-label="Lade Einladung">
        <span className="bc-label">Lädt …</span>
      </div>
    );
  }
  if (currentUser) {
    if (!code) return <LoggedInJoinPrompt />;
    if (error) {
      return (
        <AuthShell title="Das klappt so nicht" subtitle={error}>
          <ButtonLink to="/beitreten" variant="primary" size="lg" block>Anderen Code eingeben</ButtonLink>
          <ButtonLink to="/" variant="secondary" block className="mt-3">Zur App</ButtonLink>
        </AuthShell>
      );
    }
    const title = invite?.teamName ? `${invite.teamName} beitreten?` : 'Team beitreten?';
    return (
      <ConfirmJoin
        title={title}
        code={code}
        suggestedName={account?.name || currentUser.username}
        needsApproval={!!invite?.needsApproval}
        onDone={async (status, teamId) => {
          if (status === 'joined') {
            if (teamId) storeTeam(teamId);
            await refetch();
            window.location.assign('/');
            return;
          }
          await refetch();
          toast('Beitritt angefragt – ein Admin muss noch bestätigen.');
          navigate('/', { replace: true });
        }}
      />
    );
  }
  if (!code) return account ? <Lobby /> : <Navigate to="/login" replace />;
  if (error) {
    return (
      <AuthShell title="Das klappt so nicht" subtitle={error}>
        <ButtonLink to={account ? '/beitreten' : '/login'} variant="primary" size="lg" block>
          {account ? 'Anderen Code eingeben' : 'Zur Anmeldung'}
        </ButtonLink>
      </AuthShell>
    );
  }

  const title = invite?.teamName ? `${invite.teamName} beitreten?` : 'Team beitreten?';
  if (!account) return <InvitedGuest title={title} code={code} />;
  return (
    <ConfirmJoin
      title={title}
      code={code}
      suggestedName={account.name}
      needsApproval={!!invite?.needsApproval}
      onDone={async (status, teamId) => {
        if (status === 'joined') {
          if (teamId) storeTeam(teamId);
          setWelcome(true);
        }
        await refetch();
        if (status === 'pending') navigate('/beitreten', { replace: true });
      }}
    />
  );
}

/** Angemeldetes Mitglied gibt den Code für ein weiteres Team ein. */
function LoggedInJoinPrompt() {
  const navigate = useNavigate();
  const [code, setCode] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = extractCode(code);
    if (value) navigate(`/beitreten/${encodeURIComponent(value)}`);
  };

  return (
    <AuthShell title="Team beitreten" subtitle="Gib den Code oder Link von deinem Trainer ein, um einem weiteren Team beizutreten. Dein Konto bleibt dasselbe.">
      <div className="space-y-3">
        <Panel label="Einladung" padding="lg">
          <form onSubmit={submit} className="space-y-4">
            <Input
              id="join-code"
              label="Code oder Link"
              icon={KeyRound}
              required
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="font-mono font-bold"
              placeholder="ABCD2345"
            />
            <Button type="submit" variant="primary" size="lg" block iconRight={ArrowRight} disabled={!code.trim()}>Weiter</Button>
          </form>
        </Panel>
        <ButtonLink to="/" variant="ghost" block>Zurück zur App</ButtonLink>
      </div>
    </AuthShell>
  );
}

function InvitedGuest({ title, code }: { title: string; code: string }) {
  const googleEnabled = useGoogleEnabled();
  return (
    <AuthShell eyebrow="Du bist eingeladen" title={title} subtitle="Dafür brauchst du ein Konto. Das dauert eine Minute.">
      <Panel padding="lg" className="space-y-3">
        {googleEnabled && <GoogleButton onClick={() => startGoogleLogin({ code })}>Weiter mit Google</GoogleButton>}
        <ButtonLink to={`/register?code=${encodeURIComponent(code)}`} variant="primary" size="lg" block icon={UserPlus}>Konto anlegen</ButtonLink>
        <ButtonLink to={`/login?code=${encodeURIComponent(code)}`} variant="secondary" block>Ich habe schon ein Konto</ButtonLink>
      </Panel>
      <ButtonLink to="/datenschutz" variant="ghost" size="sm" block className="mt-4">Datenschutzerklärung</ButtonLink>
    </AuthShell>
  );
}

interface ConfirmJoinProps {
  title: string;
  code: string;
  suggestedName: string;
  needsApproval: boolean;
  onDone: (status: 'joined' | 'pending', teamId?: string) => Promise<void>;
}

function ConfirmJoin({ title, code, suggestedName, needsApproval, onDone }: ConfirmJoinProps) {
  const [name, setName] = useState(suggestedName);
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(false);

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setJoining(true);
    try {
      const res = await fetch('/api/public/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, name: name.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || 'Beitreten hat nicht geklappt.');
      else await onDone(data.status, data.team ? String(data.team) : undefined);
    } catch {
      setError('Netzwerkfehler. Bitte noch einmal versuchen.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <AuthShell eyebrow="Einladung" title={title}>
      <Panel padding="lg">
        <form onSubmit={join} className="space-y-4">
          <Input
            id="join-name"
            label="Dein Name im Team"
            icon={User}
            required
            maxLength={100}
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            hint="So sehen dich die anderen."
          />
          {needsApproval && <p className="text-sm text-text-muted">Ein Admin muss deinen Beitritt noch bestätigen.</p>}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <Button type="submit" variant="primary" size="lg" block iconRight={ArrowRight} loading={joining} disabled={!name.trim()}>
            {needsApproval ? 'Beitritt anfragen' : 'Beitreten'}
          </Button>
        </form>
      </Panel>
      <ButtonLink to="/beitreten" variant="ghost" size="sm" block className="mt-4">Anderen Code eingeben</ButtonLink>
    </AuthShell>
  );
}

/** Startseite ohne Team. */
function Lobby() {
  const navigate = useNavigate();
  const { account, logout, refetch, canCreateTeam } = useAuth();
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [creatingTeam, setCreatingTeam] = useState(false);
  const pending = account?.joinRequest === 'pending';

  // Nach der Freigabe geht es beim Zurückkehren von selbst weiter.
  useEffect(() => {
    if (!pending) return;
    const onVisible = () => { if (document.visibilityState === 'visible') refetch(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [pending, refetch]);

  const check = async () => {
    setChecking(true);
    await refetch();
    setChecking(false);
    toast('Stand aktualisiert', { id: 'join-status' });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    // Auch ein ganzer Link darf eingefügt werden.
    const value = extractCode(code);
    if (value) navigate(`/beitreten/${encodeURIComponent(value)}`);
  };

  return (
    <AuthShell title={`Hallo ${account?.name}`} subtitle={pending ? undefined : 'Du bist noch in keinem Team. Tritt mit dem Code oder Link von deinem Trainer bei.'}>
      <div className="space-y-4">
        {pending && (
          <Panel label="Deine Anfrage">
            <p role="status" className="flex items-start gap-3 text-sm leading-relaxed text-text">
              <Clock className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden="true" />
              Wartet auf die Bestätigung durch einen Admin. Danach kommst du hier direkt ins Team.
            </p>
            <Button block icon={RefreshCw} className="mt-4" loading={checking} onClick={check}>Stand prüfen</Button>
          </Panel>
        )}
        {account?.joinRequest === 'rejected' && (
          <p role="status" className="rounded-md border border-border bg-surface-muted p-3 text-sm text-text">
            Deine letzte Anfrage wurde abgelehnt. Frag am besten bei deinem Trainer nach.
          </p>
        )}
        <Panel label="Team beitreten">
          <form onSubmit={submit} className="space-y-4">
            <Input
              id="join-code"
              label="Code oder Link"
              icon={KeyRound}
              required
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="font-mono font-bold"
              placeholder="ABCD2345"
            />
            <Button type="submit" variant={pending ? 'secondary' : 'primary'} size="lg" block iconRight={ArrowRight} disabled={!code.trim()}>Weiter</Button>
          </form>
        </Panel>
        {canCreateTeam && (
          creatingTeam ? (
            <Panel label="Neues Team" padding="lg">
              <CreateTeamForm onCancel={() => setCreatingTeam(false)} />
            </Panel>
          ) : (
            <Button variant="secondary" size="lg" block icon={UserPlus} onClick={() => setCreatingTeam(true)}>
              Team gründen
            </Button>
          )
        )}
        <p className="text-center text-sm text-text-dim">Angemeldet als @{account?.username}</p>
        <Button variant="ghost" block icon={LogOut} onClick={async () => { await logout(); navigate('/login', { replace: true }); }}>Abmelden</Button>
        <DeleteAccountPanel teamless={{ hasPassword: account?.hasPassword ?? true }} />
      </div>
    </AuthShell>
  );
}
