import React from 'react';
import { useLocation, NavLink } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { breadcrumbFor } from '../lib/navigation.ts';

export default function Breadcrumb() {
  const location = useLocation();
  const items = breadcrumbFor(location.pathname);

  // Nicht anzeigen bei Root oder einzelnem Eintrag (keine Hierarchie)
  if (items.length <= 1) return null;

  return (
    <nav aria-label="Breadcrumb" className="hidden border-b border-border bg-surface-muted/60 sm:block">
      <ol className="mx-auto flex min-h-11 max-w-[1920px] items-center gap-2 px-[var(--page-gutter)] font-display text-micro font-bold uppercase tracking-[0.14em] text-text-dim">
        {items.map((item, index) => (
          <React.Fragment key={item.path}>
            {index > 0 && (
              <li aria-hidden="true" className="flex items-center">
                <ChevronRight className="h-3.5 w-3.5" />
              </li>
            )}
            <li className="flex items-center">
              {index === items.length - 1 ? (
                <span className="text-accent" aria-current="page">{item.label}</span>
              ) : (
                <NavLink to={item.path} className="inline-flex min-h-11 items-center transition-colors hover:text-text" end>
                  {item.label}
                </NavLink>
              )}
            </li>
          </React.Fragment>
        ))}
      </ol>
    </nav>
  );
}
