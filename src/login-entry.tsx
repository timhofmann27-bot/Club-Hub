import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ThemeProvider } from './components/ThemeProvider';
import { AuthProvider } from './contexts/AuthContext';
import Login from './pages/Login';
import AppToaster from './components/ui/AppToaster';
import { installFetchInterceptor } from './lib/fetchIntercept.ts';
import './index.css';

// Gleicher fetch-Interceptor wie im Haupt-Bundle: Bearer-Header aus
// localStorage + CSRF-Token für die Login-POSTs. Ohne ihn scheitert der
// Login mit 403 (CSRF) bzw. die 2FA/Passkey-Flows brechen.
installFetchInterceptor();

// Dieser Bundle kennt nur die Login-Seite. Jeder andere Pfad (Register,
// Datenschutz, Invite, …) lebt im Haupt-Bundle → per Voll-Seiten-Ladung
// dorthin wechseln statt client-seitig zu navigieren (es gibt hier keine
// weiteren Routen).
function LoginRoutes() {
  const { pathname, search } = useLocation();
  const isLogin = pathname === '/login' || pathname === '/admin/login';

  useEffect(() => {
    if (!isLogin) {
      window.location.href = pathname + search;
    }
  }, [pathname, search, isLogin]);

  if (!isLogin) return null;
  return <Login />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <ErrorBoundary>
        <AuthProvider>
          <BrowserRouter>
            <LoginRoutes />
          </BrowserRouter>
          {/* Ohne Toaster waren Fehler, 2FA- und Passkey-Hinweise auf /login unsichtbar */}
          <AppToaster withDock={false} />
        </AuthProvider>
      </ErrorBoundary>
    </ThemeProvider>
  </StrictMode>
);
