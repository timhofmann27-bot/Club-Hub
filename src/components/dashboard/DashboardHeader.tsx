import { CalendarDays } from 'lucide-react';
import { format } from 'date-fns';
import { de } from 'date-fns/locale';
import ProfileBanner from '../ProfileBanner';
import type { ProfileData } from '../../types';

interface DashboardHeaderProps {
  user: ProfileData | null;
  greetingText: string;
}

export default function DashboardHeader({ user, greetingText }: DashboardHeaderProps) {
  return (
    <>
      <ProfileBanner profile={user ?? {}} />

      <header className="relative overflow-hidden rounded-xl border border-border bg-surface-elevated p-5 sm:p-7">
        <CalendarDays className="pointer-events-none absolute -right-2 -top-5 hidden size-36 rotate-12 text-accent/10 sm:block" strokeWidth={1} aria-hidden="true" />
        <p className="bc-label bc-label--plain mb-2">{format(new Date(), 'EEEE, dd. MMMM', { locale: de })}</p>
        <h1 className="bc-headline relative max-w-[90%] text-3xl text-text sm:text-4xl">
          {greetingText}, <span className="text-accent">{user?.name?.trim().split(/\s+/)[0] || 'Mitglied'}</span>
        </h1>
      </header>
    </>
  );
}
