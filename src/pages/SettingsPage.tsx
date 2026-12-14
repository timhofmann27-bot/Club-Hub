import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bell, Building2, User } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Tabs from '../components/ui/Tabs';
import { useAuth } from '../contexts/AuthContext';
import AccountTab from '../components/settings/AccountTab';
import NotificationsTab from '../components/settings/NotificationsTab';
import ClubTab from '../components/settings/ClubTab';

type SettingsTab = 'konto' | 'benachrichtigungen' | 'verein';

/**
 * Einstellungen für alle: Konto | Benachrichtigungen, für Admins zusätzlich
 * Verein. Der Reiter steht in der URL (`?tab=`), damit Hinweise direkt
 * dorthin verlinken können. Name/Bild/„Über mich“ liegen im Profil.
 */
export default function SettingsPage() {
  const { isAdmin } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const requested = searchParams.get('tab');
  // Alter Reitername „system“ → „verein“.
  const normalized = requested === 'system' ? 'verein' : requested;
  const tab: SettingsTab =
    normalized === 'benachrichtigungen' || (normalized === 'verein' && isAdmin) ? normalized : 'konto';

  const setTab = (next: SettingsTab) => {
    setSearchParams(next === 'konto' ? {} : { tab: next }, { replace: true });
  };

  const tabs = [
    { id: 'konto', label: 'Konto', icon: User },
    { id: 'benachrichtigungen', label: 'Push', icon: Bell },
    ...(isAdmin ? [{ id: 'verein', label: 'Verein', icon: Building2 }] : []),
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader
        eyebrow="Ich"
        title="Einstellungen"
        subtitle={isAdmin ? 'Konto, Benachrichtigungen und Verein' : 'Konto und Benachrichtigungen'}
        className="mb-1"
      />

      <div className="sticky top-[var(--app-header-h)] z-30 -mx-[var(--page-gutter)] bg-surface/95 px-[var(--page-gutter)] backdrop-blur-md">
        <Tabs items={tabs} value={tab} onChange={(v) => setTab(v as SettingsTab)} label="Bereiche der Einstellungen" fill swipeable />
      </div>

      {tab === 'konto' && <AccountTab />}
      {tab === 'benachrichtigungen' && <NotificationsTab />}
      {tab === 'verein' && isAdmin && <ClubTab />}
    </div>
  );
}
