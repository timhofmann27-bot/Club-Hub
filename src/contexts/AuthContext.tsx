import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
  ReactNode,
} from "react";
import toast from "react-hot-toast";
import { safeGetItem, safeRemoveItem } from "../lib/storage";
import { getEventTypeConfig, loadEventTypes } from "../lib/eventTypeStore";
import { applyShopTheme } from "../lib/shopTheme";
import { clearDashboardCache, clearAdminDashboardCache } from "../lib/offlineDashboard";

export interface User {
  id: number;
  username: string;
  avatar_url?: string | null;
  role?: "admin" | "member";
  xp?: number;
  coins?: number;
  name?: string;
  equipped_title?: string | null;
  equipped_theme?: string | null;
  attended_count?: number;
  attended_by_type?: Record<string, number>;
  sync_token?: string | null;
}

interface AuthContextType {
  currentUser: User | null;
  loading: boolean;
  isAdmin: boolean;
  logout: () => Promise<void>;
  refetch: () => Promise<void>;
}

/** Vorübergehende Fehler: kein Grund, jemanden abzumelden. */
export function isTransientStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function retryDelayMs(res: Response): number {
  const retryAfter = Number(res.headers.get("Retry-After"));
  // Nicht das ganze Fenster abwarten – nur kurz, damit die App nicht hängt.
  return Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 5) * 1000 : 2000;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const checkAuth = useCallback(async () => {
    // localStorage-Wrapper verhindern Crashes in Private-Browsing / Sandbox
    const localToken =
      safeGetItem("vereinsrunde_admin_token") || safeGetItem("vereinsrunde_person_token");
    const headers: Record<string, string> = {};
    if (localToken) headers["Authorization"] = `Bearer ${localToken}`;

    try {
      let res = await fetch("/api/auth/check", {
        credentials: "include",
        headers,
      });
      // 429 (API-Limit) oder 5xx heißt NICHT "abgemeldet". Früher landete man
      // dann auf /login. Jetzt: kurz warten und erneut fragen; klappt es nicht,
      // bleibt der bisherige Nutzer angemeldet.
      for (let attempt = 0; attempt < 2 && isTransientStatus(res.status); attempt++) {
        if (res.status === 429) {
          toast.error("Zu viele Anfragen – bitte kurz warten.", { id: "rate-limit" });
        }
        await new Promise((r) => setTimeout(r, retryDelayMs(res)));
        res = await fetch("/api/auth/check", { credentials: "include", headers });
      }
      if (isTransientStatus(res.status)) {
        console.warn("[AuthContext] Auth check vorübergehend fehlgeschlagen:", res.status);
        return;
      }
      if (!res.ok) {
        // 401/403: Server sagt explizit "nicht authentifiziert" — sauber zurücksetzen
        setCurrentUser(null);
        return;
      }
      const data = await res.json();
      if (!data?.user || !data.user.role) {
        console.warn(
          "[AuthContext] Server returned user without role, treating as logged out",
          data
        );
        setCurrentUser(null);
        return;
      }
      // Namen der Terminarten: beim ersten Mal abwarten, sonst im Hintergrund auffrischen.
      const eventTypes = loadEventTypes();
      if (!getEventTypeConfig().configured) await eventTypes;
      setCurrentUser(data.user);

      // Apply equipped theme globally
      applyShopTheme(data?.user?.equipped_theme);
    } catch (err) {
      console.warn("[AuthContext] Auth check failed:", err);
      setCurrentUser(null);
      applyShopTheme(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Explizit loading=true beim mount, damit kein Flash von stale currentUser
    setLoading(true);
    checkAuth();
  }, [checkAuth]);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
    await fetch("/api/public/logout", { method: "POST", credentials: "include" }).catch(() => {});
    safeRemoveItem("vereinsrunde_admin_token");
    safeRemoveItem("vereinsrunde_person_token");
    // Offline-Dashboard-Cache leeren — sonst sieht der nächste Nutzer auf
    // demselben Gerät offline den personenbezogenen Stand des Vorgängers.
    clearDashboardCache();
    clearAdminDashboardCache();
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      regs.forEach((r) => r.unregister());
    }
    if ("caches" in window) {
      const names = await caches.keys();
      names.forEach((n) => caches.delete(n));
    }
    setCurrentUser(null);
    applyShopTheme(null);
    // Re-check: sicherstellen dass nichts gecached ist und Server-Status sauber ist
    setLoading(true);
    try {
      await checkAuth();
    } catch {
      setCurrentUser(null);
    } finally {
      setLoading(false);
    }
  }, [checkAuth]);

  // useMemo: Provider-Value ist stabil, solange sich currentUser/loading nicht ändern.
  // Sonst re-rendern ALLE Consumer bei jedem State-Update.
  const value = useMemo<AuthContextType>(
    () => ({
      currentUser,
      loading,
      isAdmin: currentUser?.role === "admin",
      logout,
      refetch: checkAuth,
    }),
    [currentUser, loading, logout, checkAuth]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

/**
 * Convenience-Hook: nur der Admin-Status. Vermeidet das volle Context-Read
 * in Komponenten, die ausschließlich zwischen „Admin-only" UI vs. „Member UI"
 * unterscheiden müssen (z. B. Verwalten-Button, AdminTabs).
 */
export function useIsAdmin(): boolean {
  const { isAdmin } = useAuth();
  return isAdmin;
}
