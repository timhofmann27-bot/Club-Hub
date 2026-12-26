import React, { Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';

function LegacyProfileRedirect() {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={id ? `/profil/${id}` : '/profil'} replace />;
}
import AppToaster from './components/ui/AppToaster';
import AdminLayout from './components/AdminLayout';
import Login from './pages/Login';
import { PageSkeleton } from './components/ui/Skeleton';
import { OfflineBanner } from './components/ui/OfflineBanner';
import { useWebVitals, trackPageView } from './lib/analytics';
import { useServiceWorkerMessages } from './lib/pushEvents.ts';
import ScreenProtector from './components/ScreenProtector';
import { useKeyboardShortcuts, ShortcutsModal, SHORTCUTS_OPEN_EVENT } from './lib/keyboardShortcuts.tsx';
import InstallAppBanner from './components/InstallAppBanner';
import PushPrompt from './components/PushPrompt';
import { useOfflineCheckinSync } from './lib/offlineCheckinSync.ts';
import { useOfflineRsvpSync } from './lib/offlineRsvpSync.ts';
import { useOfflineWritesSync } from './lib/offlineWritesSync.ts';
import { useOfflinePhotosSync } from './lib/offlinePhotosSync.ts';
import { useSwipeBack } from './lib/swipeBack.ts';

function ScrollToTop() {
  const { pathname } = useLocation();
  React.useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}


const Dashboard = React.lazy(() => import('./pages/Dashboard'));
const EventDetails = React.lazy(() => import('./pages/EventDetails'));
const Persons = React.lazy(() => import('./pages/Persons'));
const OrgaPage = React.lazy(() => import('./pages/OrgaPage'));
const InviteRedirect = React.lazy(() => import('./pages/InviteRedirect'));
const AccountDeletionInfo = React.lazy(() => import('./pages/AccountDeletionInfo'));
const AndroidDownload = React.lazy(() => import('./pages/AndroidDownload'));
const Privacy = React.lazy(() => import('./pages/Privacy'));
const Register = React.lazy(() => import('./pages/Register'));
const JoinTeam = React.lazy(() => import('./pages/JoinTeam'));
const PasswordResetRequests = React.lazy(() => import('./pages/PasswordResetRequests'));
const Pinnwand = React.lazy(() => import('./pages/Pinnwand'));
const MemberProfile = React.lazy(() => import('./pages/MemberProfile'));
const ShopPage = React.lazy(() => import('./pages/ShopPage'));
const CalendarPage = React.lazy(() => import('./pages/CalendarPage'));
const SatzungPage = React.lazy(() => import('./pages/SatzungPage'));
const CreateTeamPage = React.lazy(() => import('./pages/CreateTeamPage'));
const SettingsPage = React.lazy(() => import('./pages/SettingsPage'));
const Checkin = React.lazy(() => import('./pages/Checkin'));
const GuestEvent = React.lazy(() => import('./pages/GuestEvent'));
const CheckinScanner = React.lazy(() => import('./pages/CheckinScanner'));

function Analytics() {
  const location = useLocation();
  
  useWebVitals();
  
  useEffect(() => {
    const page = location.pathname.startsWith('/gast/') ? '/gast/[link]' : location.pathname;
    trackPageView(page);
  }, [location.pathname]);
  
  return null;
}

// Reicht Service-Worker-Nachrichten an die App weiter: Push im offenen
// Fenster löst ein Refresh der offenen Daten aus, und ein Navigations-
// Wunsch aus einem Notification-Klick wird als Router-Navigation umgesetzt.
function PushMessageHandler() {
  const navigate = useNavigate();
  useServiceWorkerMessages((url) => navigate(url));
  return null;
}

// H2: Offline gesammelte Check-ins synchronisieren — beim Laden (falls
// online) und bei jedem online-Event (Flugmodus aus, Netz zurück).
function OfflineCheckinSyncHandler() {
  useOfflineCheckinSync();
  return null;
}

// Offline gesammelte Rückmeldungen nachsenden (gleiches Muster wie Check-ins).
function OfflineRsvpSyncHandler() {
  useOfflineRsvpSync();
  return null;
}

// Offline gesammelte Writes (Pinnwand-Kommentare, Umfrage-Stimmen) nachsenden.
function OfflineWritesSyncHandler() {
  useOfflineWritesSync();
  return null;
}

// Offline gesammelte Fotos nachsenden (IndexedDB-Queue).
function OfflinePhotosSyncHandler() {
  useOfflinePhotosSync();
  return null;
}

// iOS-artige Zurück-Geste: Wisch vom linken Rand navigiert zurück.
function SwipeBackHandler() {
  useSwipeBack();
  return null;
}

function KeyboardShortcutsHandler() {
  useKeyboardShortcuts();
  const [showShortcuts, setShowShortcuts] = useState(false);

  useEffect(() => {
    const onOpen = () => setShowShortcuts(true);
    window.addEventListener(SHORTCUTS_OPEN_EVENT, onOpen as EventListener);
    return () => window.removeEventListener(SHORTCUTS_OPEN_EVENT, onOpen as EventListener);
  }, []);

  return (
    <ShortcutsModal isOpen={showShortcuts} onClose={() => setShowShortcuts(false)} />
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <Analytics />
      <PushMessageHandler />
      <OfflineCheckinSyncHandler />
      <OfflineRsvpSyncHandler />
      <OfflineWritesSyncHandler />
      <OfflinePhotosSyncHandler />
      <SwipeBackHandler />
      <KeyboardShortcutsHandler />
      <AppToaster />
      <OfflineBanner />
      <ScreenProtector />
      <InstallAppBanner />
      <PushPrompt />
      <Suspense fallback={<PageSkeleton />}>
        <Routes>
          <Route path="/admin/login" element={<Navigate to="/login" replace />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register-request" element={<Navigate to="/register" replace />} />
          <Route path="/register" element={<Register />} />
          <Route path="/beitreten/:code?" element={<JoinTeam />} />
          <Route path="/checkin/:eventId" element={<Checkin />} />
          <Route path="/gast/:token" element={<GuestEvent />} />
          <Route path="/datenschutz" element={<Privacy />} />
          <Route path="/konto-loeschen" element={<AccountDeletionInfo />} />
          <Route path="/download" element={<AndroidDownload />} />
          
          <Route path="/" element={<AdminLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="events/:id" element={<EventDetails />} />
            {/* Alte Einladungslinks → Aktion in der App (Login nötig) */}
            <Route path="invite/:token" element={<InviteRedirect />} />
            <Route path="persons" element={<Persons />} />
            <Route path="persons/requests" element={<Navigate to="/persons?tab=anfragen" replace />} />
            <Route path="registration-requests" element={<Navigate to="/persons?tab=anfragen" replace />} />
            <Route path="password-reset-requests" element={<PasswordResetRequests />} />
            <Route path="orga" element={<OrgaPage />} />
            <Route path="stats" element={<Navigate to="/orga#statistik" replace />} />
            <Route path="shop" element={<ShopPage />} />
            <Route path="admin/shop" element={<Navigate to="/shop?tab=bestellungen" replace />} />
            <Route path="admin/suggestions" element={<Navigate to="/orga#vorschlaege" replace />} />
            <Route path="dashboard" element={<Navigate to="/" replace />} />
            <Route path="kalender" element={<CalendarPage />} />
            <Route path="pinnwand" element={<Pinnwand />} />
            <Route path="satzung" element={<SatzungPage />} />
            <Route path="strafenkatalog" element={<Navigate to="/satzung" replace />} />
            <Route path="team-gruenden" element={<CreateTeamPage />} />
            <Route path="profil" element={<MemberProfile />} />
            <Route path="profil/:id" element={<MemberProfile />} />
            {/* Alte Profil-Links/QR-Codes zeigten auf /profile/:id */}
            <Route path="profile" element={<Navigate to="/profil" replace />} />
            <Route path="profile/:id" element={<LegacyProfileRedirect />} />
            <Route path="einstellungen" element={<SettingsPage />} />
            <Route path="checkin" element={<CheckinScanner />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
