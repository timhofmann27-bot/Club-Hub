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
import { clearSessionToken } from "../lib/sessionToken";
import { getEventTypeConfig, loadEventTypes } from "../lib/eventTypeStore";
import { applyShopTheme } from "../lib/shopTheme";
import { clearDashboardCache, clearAdminDashboardCache } from "../lib/offlineDashboard";
import { clearTeam, storeTeam } from "../lib/teamSelection";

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
  can_finance?: boolean;
}

/** Team, in dem die App gerade läuft, und alle Teams dieses Kontos. */
export interface TeamInfo {
  id: string;
  name: string | null;
  role?: "admin" | "member";
}

/** Angemeldet, aber noch in keinem Team (Startseite /beitreten). */
export interface TeamlessAccount {
  username: string;
  name: string;
  hasPassword: boolean;
  joinRequest: "pending" | "rejected" | null;
  mayCreateTeam?: boolean;
}

interface AuthContextType {
  currentUser: User | null;
  account: TeamlessAccount | null;
  loading: boolean;
  isAdmin: boolean;
  /** Team der aktuellen Sitzung (Server-bestätigt). */
  team: TeamInfo | null;
  /** Alle Teams des Kontos (für den Umschalter). */
  teams: TeamInfo[];
  /** Kassenrecht: Admin oder Rolle wie „Schatzmeister“. */
  canFinance: boolean;
  /** Darf ein neues Team gründen. */
  canCreateTeam: boolean;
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
  const [account, setAccount] = useState<TeamlessAccount | null>(null);
  const [team, setTeam] = useState<TeamInfo | null>(null);
  const [teams, setTeams] = useState<TeamInfo[]>([]);
  const [mayCreateTeam, setMayCreateTeam] = useState(false);
  const [loading, setLoading] = useState(true);

  const checkAuth = useCallback(async () => {
    try {
      let res = await fetch("/api/auth/check", { credentials: "include" });
      // 429 (API-Limit) oder 5xx heißt NICHT "abgemeldet". Früher landete man
      // dann auf /login. Jetzt: kurz warten und erneut fragen; klappt es nicht,
      // bleibt der bisherige Nutzer angemeldet.
      for (let attempt = 0; attempt < 2 && isTransientStatus(res.status); attempt++) {
        if (res.status === 429) {
          toast.error("Zu viele Anfragen – bitte kurz warten.", { id: "rate-limit" });
        }
        await new Promise((r) => setTimeout(r, retryDelayMs(res)));
        res = await fetch("/api/auth/check", { credentials: "include" });
      }
      if (isTransientStatus(res.status)) {
        console.warn("[AuthContext] Auth check vorübergehend fehlgeschlagen:", res.status);
        return;
      }
      if (!res.ok) {
        // 401/403: Server sagt explizit "nicht authentifiziert" — sauber zurücksetzen
        setCurrentUser(null);
        setAccount(null);
        setTeam(null);
        setTeams([]);
        setMayCreateTeam(false);
        return;
      }
      const data = await res.json();
      setAccount(data?.account ?? null);
      setMayCreateTeam(data?.mayCreateTeam === true || data?.account?.mayCreateTeam === true);
      if (data?.account) {
        setCurrentUser(null);
        setTeam(null);
        setTeams([]);
        return;
      }
      if (!data?.user || !data.user.role) {
        console.warn(
          "[AuthContext] Server returned user without role, treating as logged out",
          data
        );
        setCurrentUser(null);
        setTeam(null);
        setTeams([]);
        return;
      }
      // Vom Server bestätigtes Team merken (z. B. Fallback, wenn das lokale Team weg ist).
      if (data.team?.id) storeTeam(data.team.id);
      setTeam(data.team ?? null);
      setTeams(Array.isArray(data.teams) ? data.teams : []);
      // Namen der Terminarten: beim ersten Mal abwarten, sonst im Hintergrund auffrischen.
      const eventTypes = loadEventTypes();
      if (!getEventTypeConfig().configured) await eventTypes;
      setCurrentUser(data.user);

      // Apply equipped theme globally
      applyShopTheme(data?.user?.equipped_theme);
    } catch (err) {
      console.warn("[AuthContext] Auth check failed:", err);
      setCurrentUser(null);
      setTeam(null);
      setTeams([]);
      setMayCreateTeam(false);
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
    clearSessionToken();
    clearTeam();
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
    setAccount(null);
    setTeam(null);
    setTeams([]);
    setMayCreateTeam(false);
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
      account,
      loading,
      isAdmin: currentUser?.role === "admin",
      team,
      teams,
      canFinance: currentUser?.role === "admin" || currentUser?.can_finance === true,
      canCreateTeam: mayCreateTeam,
      logout,
      refetch: checkAuth,
    }),
    [currentUser, account, loading, team, teams, mayCreateTeam, logout, checkAuth]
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
