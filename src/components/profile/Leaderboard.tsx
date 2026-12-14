import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import Avatar from '../Avatar';
import Panel from '../ui/Panel';
import { haptics } from '../../lib/haptics';
import { cn } from '../../lib/utils';

/**
 * Rangliste (Aktivität) als kompakte Tabelle: Platz · Mitglied · Level · XP.
 * Lebt im eigenen Profil (Reiter „Übersicht“).
 * Zeigt die Top 5, aufklappbar auf alle 20, plus die eigene Zeile.
 */
export interface LeaderboardEntry {
  id: number;
  name: string;
  username?: string | null;
  avatar_url?: string | null;
  equipped_title?: string | null;
  xp: number;
  level: number;
  rank: number;
}

interface LeaderboardProps {
  leaderboard: LeaderboardEntry[];
  myId?: number | null;
}

export default function Leaderboard({ leaderboard, myId }: LeaderboardProps) {
  const [showAll, setShowAll] = useState(false);
  if (leaderboard.length === 0) return null;

  const visible = showAll ? leaderboard : leaderboard.slice(0, 5);
  const me = myId ? leaderboard.find((m) => m.id === myId) : undefined;
  const meHidden = me && !visible.some((m) => m.id === me.id);

  const Row = ({ m }: { m: LeaderboardEntry }) => {
    const isMe = m.id === myId;
    return (
      <tr className={cn('border-t border-border', isMe && 'bg-accent/[0.07]')}>
        <td className="py-2 pl-4 pr-2 text-center">
          <span className={cn('bc-number text-lg', m.rank <= 3 ? 'text-accent' : 'text-text-dim')}>{m.rank}</span>
        </td>
        <td className="py-2 pr-2">
          <Link to={`/profil/${m.id}`} className="flex min-h-11 min-w-0 items-center gap-2.5">
            <Avatar name={m.name} avatarUrl={m.avatar_url} size="sm" />
            <span className="min-w-0">
              <span className={cn('block truncate text-sm font-semibold', isMe ? 'text-accent' : 'text-text')}>
                {m.name}
                {isMe && ' (Du)'}
              </span>
              {m.equipped_title && <span className="block truncate text-xs text-text-dim">{m.equipped_title}</span>}
            </span>
          </Link>
        </td>
        <td className="py-2 pr-2 text-right font-display text-sm font-bold tabular-nums text-text-muted">{m.level}</td>
        <td className="py-2 pr-4 text-right bc-number text-base text-text">{m.xp}</td>
      </tr>
    );
  };

  return (
    <Panel label="Rangliste" padding="none" className="overflow-hidden" action={<span className="pr-4 text-xs text-text-dim">Top {leaderboard.length}</span>}>
      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">Aktivitätsrangliste nach XP</caption>
        <colgroup>
          <col className="w-12" />
          <col />
          <col className="w-12" />
          <col className="w-16" />
        </colgroup>
        <thead>
          <tr className="font-display text-micro font-bold uppercase tracking-[0.1em] text-text-dim">
            <th scope="col" className="pb-2 pl-4 pr-2 text-center font-bold">#</th>
            <th scope="col" className="pb-2 pr-2 text-left font-bold">Mitglied</th>
            <th scope="col" className="pb-2 pr-2 text-right font-bold">Lvl</th>
            <th scope="col" className="pb-2 pr-4 text-right font-bold">XP</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((m) => (
            <Row key={m.id} m={m} />
          ))}
          {meHidden && me && <Row m={me} />}
        </tbody>
      </table>
      {leaderboard.length > 5 && (
        <button
          type="button"
          onClick={() => {
            haptics.lightClick();
            setShowAll((v) => !v);
          }}
          aria-expanded={showAll}
          className="flex min-h-11 w-full items-center justify-center gap-1.5 border-t border-border font-display text-xs font-bold uppercase tracking-[0.06em] text-text-dim transition-colors hover:text-text"
        >
          {showAll ? 'Weniger anzeigen' : 'Alle anzeigen'}
          <ChevronDown className={cn('h-4 w-4 transition-transform', showAll && 'rotate-180')} aria-hidden="true" />
        </button>
      )}
    </Panel>
  );
}
