import { ArrowRight } from 'lucide-react';
import AuthShell from '../components/AuthShell';
import { ButtonLink } from '../components/ui/Button';
import Panel from '../components/ui/Panel';
import { useAuth } from '../contexts/AuthContext';

export default function AccountDeletionInfo() {
  const { currentUser, loading } = useAuth();

  return (
    <AuthShell title="Vereinsrunde-Konto löschen">
      <Panel padding="lg" className="space-y-4 text-sm leading-relaxed text-text-muted">
        <p>Du kannst dein Konto und deine persönlichen Daten auch im Browser löschen. Melde dich dazu bei derselben Vereinsrunde-Instanz an, die du in der App verwendest.</p>
        <ol className="list-decimal space-y-2 pl-5">
          <li>Öffne in der App oder im Browser <strong>Einstellungen → Konto</strong>.</li>
          <li>Wähle <strong>Konto löschen</strong> und bestätige die Löschung. Falls dein Konto ein Passwort hat, wirst du danach gefragt.</li>
        </ol>
        <p>Deine Anmeldung und dein Profil werden gelöscht. Beiträge und Kommentare können anonymisiert unter „Ehemaliges Mitglied“ sichtbar bleiben.</p>
        <p>Falls du keinen Zugang mehr hast oder das letzte Verwaltungskonto verwaltest, wende dich an den Betreiber deiner Vereinsrunde-Instanz.</p>
        {!loading && (
          <ButtonLink
            to={currentUser ? '/einstellungen?tab=konto' : '/login?weiter=konto-loeschen'}
            iconRight={ArrowRight}
            block
          >
            {currentUser ? 'Kontoeinstellungen öffnen' : 'Anmelden und Konto öffnen'}
          </ButtonLink>
        )}
        <ButtonLink to="/datenschutz" variant="ghost" block>Datenschutzerklärung</ButtonLink>
      </Panel>
    </AuthShell>
  );
}
