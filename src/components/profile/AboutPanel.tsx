import React from 'react';
import Panel from '../ui/Panel';
import { cn } from '../../lib/utils';
import type { Profile } from './profileData';

/** „Über mich“: Bio, Interessen. */
export default function AboutPanel({ profile }: { profile: Profile }) {
  return (
    <Panel label="Über mich">
      <div className="space-y-3">
        {profile.bio && <p className="whitespace-pre-wrap text-[0.9375rem] leading-relaxed text-text">{profile.bio}</p>}
        {profile.interests && (
          <div className={cn('space-y-2', profile.bio && 'border-t border-border pt-3')}>
            <p className="font-display text-micro font-bold uppercase tracking-[0.12em] text-text-dim">Interessen</p>
            <p className="text-sm text-text">{profile.interests}</p>
          </div>
        )}
      </div>
    </Panel>
  );
}
