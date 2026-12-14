/** Gemeinsame Typen der Mitglieder-Seite (/persons). */
export interface SupportPoint {
  id: number;
  name: string;
  description?: string | null;
  color: string;
  created_at: string;
  member_count?: number;
}

export interface GroupMember {
  id: number;
  name: string;
  username?: string;
  avatar_url?: string | null;
  joined_at: string;
}

export interface Person {
  id: number;
  name: string;
  username?: string;
  avatar_url?: string | null;
  notes?: string;
  /** 1 = App-Konto vorhanden (nur Admin-Liste); 0 = kann nicht eingeladen werden */
  has_profile?: number;
  achievements?: {
    id: string;
    title: string;
    description: string;
    icon: string;
  }[];
  rank?: {
    title: string;
    color: string;
  };
  equipped_title?: string | null;
  equipped_calling_card?: string | null;
  jaeger_coins?: number;
  skill_level?: string;
  interests?: string;
}
