import { CalendarCheck, CalendarDays, MessageCircle, UsersRound } from 'lucide-react';
import { cn } from '../lib/utils';

export interface AuthShellProps {
  eyebrow?: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  showOverview?: boolean;
  children: React.ReactNode;
  className?: string;
}

export function BrandMark({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <img src="/jt-logo.webp" alt="" width="44" height="44" className="shrink-0 rounded-md" />
      <span className="bc-headline text-2xl">Vereinsrunde</span>
    </div>
  );
}

function AuthOverview() {
  return (
    <aside className="relative hidden min-h-[38rem] overflow-hidden rounded-3xl bg-surface-elevated p-10 lg:flex lg:flex-col xl:p-14">
      <BrandMark />
      <div aria-hidden="true" className="relative my-auto grid min-h-64 place-items-center">
        <div className="absolute size-64 rounded-full border border-accent/20" />
        <div className="absolute size-52 rounded-full border border-accent/25 bg-accent/5" />
        <div className="relative grid size-32 rotate-[-8deg] place-items-center rounded-3xl border border-border bg-surface-muted shadow-overlay">
          <CalendarCheck className="size-16 text-accent" strokeWidth={1.4} />
        </div>
        <span className="absolute left-[calc(50%-8rem)] top-12 grid size-12 place-items-center rounded-xl bg-accent text-accent-foreground shadow-panel">
          <UsersRound className="size-6" />
        </span>
        <span className="absolute bottom-8 right-[calc(50%-8rem)] grid size-12 place-items-center rounded-xl border border-border bg-surface-muted text-accent shadow-panel">
          <MessageCircle className="size-6" />
        </span>
      </div>
      <p className="bc-headline max-w-sm text-4xl xl:text-5xl">Alles für eure nächste Runde.</p>
      <p className="mt-4 max-w-sm text-base leading-relaxed text-text-muted">
        Termine, Rückmeldungen und die Pinnwand für euren Verein an einem Ort.
      </p>
    </aside>
  );
}

export default function AuthShell({ eyebrow, title, subtitle, showOverview = false, children, className }: AuthShellProps) {
  return (
    <main className="ember-ambient flex min-h-dvh items-center justify-center px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] sm:px-8">
      <div className={cn('mx-auto grid w-full items-center', showOverview && 'max-w-6xl gap-12 lg:grid-cols-[1.05fr_1fr] xl:gap-20')}>
        {showOverview && <AuthOverview />}
        <div className={cn('mx-auto w-full max-w-[400px] animate-fade-in', className)}>
          <header className="mb-6">
            <BrandMark className={cn('mb-8', showOverview && 'lg:hidden')} />
            {eyebrow && (
              <p className="mb-3 flex items-center gap-2 text-sm font-medium text-text-muted">
                <CalendarDays className="size-4 text-accent" aria-hidden="true" />
                {eyebrow}
              </p>
            )}
            <h1 className="bc-headline text-4xl sm:text-[2.75rem]">{title}</h1>
            {subtitle && <p className="mt-3 text-sm leading-relaxed text-text-muted">{subtitle}</p>}
          </header>
          {children}
        </div>
      </div>
    </main>
  );
}
