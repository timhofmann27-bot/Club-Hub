import { cn } from '../../lib/utils';

/**
 * Seitenkopf: Mikro-Label · Headline (genau ein h1 pro Seite) · Unterzeile
 * und rechts optionale Aktionen. Headline als schmale Versalien-Bauchbinde.
 */
export interface PageHeaderProps {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  /** Heading-Level, Standard h1 */
  as?: 'h1' | 'h2';
  className?: string;
}

export default function PageHeader({ eyebrow, title, subtitle, actions, as: Heading = 'h1', className }: PageHeaderProps) {
  return (
    <header className={cn('mb-7 flex flex-wrap items-end justify-between gap-x-4 gap-y-3', className)}>
      <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
        {eyebrow && <p className="bc-label mb-2">{eyebrow}</p>}
        <Heading className="bc-headline text-[1.875rem] text-text [hyphens:manual] sm:text-4xl">{title}</Heading>
        {subtitle && <p className="mt-2 max-w-prose text-[0.9375rem] leading-relaxed text-text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}
