export type EventStatus = 'yes' | 'no' | 'maybe' | 'pending';

export type EventType = 'event' | 'wanderung' | 'sport' | 'demo' | 'spontan';

export type UserRole = 'admin' | 'member';

export interface Event {
  id: number;
  title: string;
  description?: string | null;
  date: string;
  location?: string | null;
  meeting_point?: string | null;
  response_deadline?: string | null;
  type: EventType;
  is_archived?: 0 | 1 | boolean;
  yes_count?: number;
}

export interface EventFormData {
  title: string;
  date: string;
  location: string;
  meeting_point: string;
  description: string;
  response_deadline: string;
  type: EventType;
  route_link?: string;
  recurrence_pattern?: string | null;
  recurrence_until?: string | null;
  /** iCal-Erinnerungen (RFC-5545-TRIGGER), null = Standard im Builder. */
  calendar_alarms?: string[] | null;
}

export interface Invitation {
  id: number;
  token: string;
  status: EventStatus;
  response_deadline?: string | null;
  event_type?: EventType;
}

export interface InvitationWithEvent extends Invitation {
  event_id?: number | null;
  title: string;
  date: string;
  location?: string | null;
  description?: string | null;
  meeting_point?: string | null;
  response_deadline?: string | null;
  type?: EventType;
}

export interface DatePollOption {
  id: number;
  proposed_date: string;
  location?: string | null;
  meeting_point?: string | null;
  type: EventType;
  yes_count: number;
  maybe_count: number;
  no_count: number;
  my_vote?: EventStatus;
}

export interface DatePoll {
  id: number;
  title: string;
  description?: string | null;
  deadline?: string | null;
  is_closed: boolean;
  options: DatePollOption[];
}

export interface DatePollFormOption {
  proposed_date: string;
  location: string;
  meeting_point: string;
  type: EventType;
}

export interface DatePollFormData {
  title: string;
  description: string;
  deadline?: string;
  options: DatePollFormOption[];
}

export interface Stats {
  total_events?: number;
  total_invitees?: number;
  total_yes?: number;
  archived_events?: number;
  archived_pct?: number;
}

export interface RecentResponse {
  person_name: string;
  event_title: string;
  status: EventStatus;
  comment?: string | null;
  responded_at?: string | null;
}

export interface ChecklistItem {
  id: number;
  event_id: number;
  item_name: string;
  notes?: string | null;
  quantity?: number;
  claimer_person_id?: number | null;
  claimer_name?: string | null;
  created_at?: string;
}

/** Vergebene Strafe (Katalogeintrag als Snapshot, ohne Punkte) */
export interface Penalty {
  id: number;
  person_id: number;
  person_name?: string;
  catalog_id: number | null;
  title: string;
  in_kind_penalty: string | null;
  /** Geldstrafe in Cent (dann ist in_kind_penalty leer) */
  amount_cents?: number | null;
  note: string | null;
  event_id: number | null;
  event_title: string | null;
  status: 'open' | 'done' | 'revoked';
  created_at: string;
  resolved_at: string | null;
}

/** Eintrag im Strafenkatalog (Vorlage für Strafen) */
export interface PenaltyCatalogEntry {
  id: number;
  title: string;
  description: string | null;
  /** Sachstrafe (Freitext) – oder stattdessen amount_cents */
  in_kind_penalty: string | null;
  /** Geldstrafe in Cent */
  amount_cents?: number | null;
  is_active: number;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface Person {
  id: number;
  name: string;
  username?: string;
  email?: string | null;
  avatar_url?: string | null;
  equipped_title?: string | null;
  equipped_calling_card?: string | null;
}

export interface MemberGroup {
  id: number;
  name: string;
  description?: string | null;
  color: string;
  created_at: string;
  member_count?: number;
}

export interface GroupMembership {
  person_id: number;
  group_id: number;
  joined_at: string;
}

export interface GroupWithMembers extends MemberGroup {
  members: Person[];
}

export interface CurrentUser {
  username: string;
  avatar_url?: string | null;
  role?: UserRole;
}

export interface ProfileData {
  id?: number;
  name?: string;
  username?: string;
  avatar_url?: string | null;
  equipped_title?: string | null;
  equipped_calling_card?: string | null;
  jaeger_coins?: number;
  dailyCoinsAwarded?: boolean;
  xp?: number;
}

export const EVENT_STATUS_LABEL: Record<EventStatus, string> = {
  yes: 'Dabei',
  no: 'Nein',
  maybe: 'Vielleicht',
  pending: 'Ausstehend',
};

export const EVENT_TYPE_LABEL: Record<EventType, string> = {
  event: 'Aktion',
  wanderung: 'Wanderung',
  sport: 'Sport',
  demo: 'Demo',
  spontan: 'Spontan',
};

export * from './board.ts';

