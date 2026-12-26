import React from 'react';
import { Check } from 'lucide-react';
import Panel from '../ui/Panel';
import Sticker from '../ui/Sticker';
import { cn } from '../../lib/utils';
import { visibleAchievements, countEarned, type Profile } from './profileData';

/** Reiter „Erfolge“: alle Auszeichnungen mit Fortschritt. */
export default function ProfileAchievementsTab({ profile }: { profile: Profile }) {
  return (
    <Panel
      label="Rang & Auszeichnungen"
      action={<span className="text-xs tabular-nums text-text-dim">{countEarned(profile)} / {visibleAchievements(profile).length}</span>}
    >
      <ul className="divide-y divide-border">
        {visibleAchievements(profile).map((ach) => {
          const Icon = ach.icon;
          const prog = profile.achievementProgress?.find((p) => p.id === ach.id);
          const hasIt = prog ? prog.earned : profile.achievements?.some((myAch) => myAch.id === ach.id);
          const progress = prog?.progress ?? (hasIt ? 1 : 0);
          const target = prog?.target ?? 1;
          const pct = Math.min(100, Math.round((progress / Math.max(1, target)) * 100));
          return (
            <li key={ach.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-center gap-3">
                <span
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-md border',
                    hasIt ? 'border-accent/40 bg-accent/12 text-accent' : 'border-border bg-surface-elevated text-text-dim',
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn('text-sm font-semibold leading-tight', hasIt ? 'text-text' : 'text-text-muted')}>{ach.title}</p>
                  <p className="mt-0.5 text-xs leading-snug text-text-dim">{ach.description}</p>
                </div>
                {hasIt ? (
                  <Sticker tone="success" icon={Check}>Erreicht</Sticker>
                ) : (
                  <span className="shrink-0 text-xs font-semibold tabular-nums text-text-dim">{progress}/{target}</span>
                )}
              </div>
              {!hasIt && (
                <div className="mt-2 pl-12">
                  <div
                    className="h-1.5 overflow-hidden rounded-full bg-surface-elevated"
                    role="progressbar"
                    aria-label={`Fortschritt ${ach.title}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                  >
                    <div className="h-full rounded-full bg-accent/70 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
