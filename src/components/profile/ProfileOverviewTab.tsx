import React from 'react';
import { Link } from 'react-router-dom';
import { Calendar, ChevronRight, User } from 'lucide-react';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import Scoreboard from '../ui/Scoreboard';
import EmptyState from '../ui/EmptyState';
import AboutPanel from './AboutPanel';
import Leaderboard, { type LeaderboardEntry } from './Leaderboard';
import { visibleAchievements, countEarned, typeName, type Profile, type ProfileTab } from './profileData';

/** Übersicht eines fremden Profils: Teilnahmen, Aktionsarten, Über mich. */
export function OtherProfileOverview({ profile }: { profile: Profile }) {
  const byType = profile.attended_by_type ?? {};
  return (
    <>
      <Scoreboard
        items={[
          { label: 'Dabei', value: profile.attended_count ?? 0, tone: 'accent' },
          { label: 'Arten', value: Object.keys(byType).length },
          { label: 'Erfolge', value: `${countEarned(profile)}/${visibleAchievements(profile).length}` },
        ]}
      />
      {Object.keys(byType).length > 0 && (
        <Panel label="Nach Aktionsart">
          <ul className="divide-y divide-border">
            {Object.entries(byType).map(([type, count]) => (
              <li key={type} className="flex items-center justify-between py-2.5 text-sm first:pt-0 last:pb-0">
                <span className="text-text-muted">{typeName(type)}</span>
                <span className="bc-number text-lg text-text">{count}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {(profile.bio || profile.interests || profile.skill_level) && <AboutPanel profile={profile} />}
    </>
  );
}

interface OwnProfileOverviewProps {
  profile: Profile;
  pendingCount: number;
  leaderboard: LeaderboardEntry[];
  myId: number | null;
  onGoTo: (tab: ProfileTab) => void;
}

/** Übersicht des eigenen Profils: Strafen, offene Rückmeldungen, Rangliste, Über mich. */
export function OwnProfileOverview({ profile, pendingCount, leaderboard, myId, onGoTo }: OwnProfileOverviewProps) {
  return (
    <>
      {pendingCount > 0 && (
        <Panel tone="accent" bar="accent" padding="sm">
          <button
            type="button"
            onClick={() => onGoTo('events')}
            className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
          >
            <span className="text-[0.9375rem] text-text">
              <strong className="font-bold">{pendingCount}</strong> offene Rückmeldung{pendingCount === 1 ? '' : 'en'}
            </span>
            <span className="flex shrink-0 items-center gap-1 font-display text-xs font-bold uppercase tracking-[0.08em] text-accent">
              Antworten <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </button>
        </Panel>
      )}

      <Leaderboard leaderboard={leaderboard} myId={myId} />

      {(profile.bio || profile.interests || profile.skill_level) ? (
        <AboutPanel profile={profile} />
      ) : (
        <Panel label="Über mich">
          <EmptyState
            compact
            icon={User}
            title="Noch nichts über dich"
            hint="Erzähl den anderen, was du machst und kannst."
            action={<Button variant="secondary" size="sm" onClick={() => onGoTo('settings')}>Profil ausfüllen</Button>}
          />
        </Panel>
      )}

      {profile.sync_token && (
        <Link
          to="/kalender"
          className="bc-panel flex min-h-12 items-center justify-between gap-3 px-4 py-3 transition-colors hover:border-accent/40"
        >
          <span className="flex items-center gap-2.5 text-sm font-semibold text-text">
            <Calendar className="h-4 w-4 text-accent" aria-hidden="true" />
            Kalender abonnieren
          </span>
          <ChevronRight className="h-4 w-4 text-text-dim" aria-hidden="true" />
        </Link>
      )}
    </>
  );
}
