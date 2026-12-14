import { useRef } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useRegisterSwipeTabs } from '../../lib/swipeNav';

/**
 * Tabs mit echter tablist-Semantik (Pfeiltasten, aria-selected).
 *
 * - `underline`: Seiten-Reiter, horizontal scrollbar, aktiver Reiter mit
 *   Akzentbalken unten — wie die Bauchbinde im TV.
 * - `segmented`: Filter/Umschalter, aktiver Teil als Akzentblock.
 */
export interface TabItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  count?: number;
  /** Nur Icon zeigen (Label bleibt als aria-label/title erhalten) */
  iconOnly?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  /** Zugänglicher Name der Tab-Leiste */
  label: string;
  variant?: 'underline' | 'segmented';
  className?: string;
  /** Underline-Tabs teilen sich die volle Breite (statt horizontal zu scrollen) */
  fill?: boolean;
  /** id-Präfix, damit Panels per aria-controls verknüpft werden können */
  idPrefix?: string;
  /** Haupt-Reiter der Seite: per Wischen über den Inhalt wechselbar (src/lib/swipeNav.ts) */
  swipeable?: boolean;
}

export default function Tabs({ items, value, onChange, label, variant = 'underline', className, idPrefix, fill = false, swipeable = false }: TabsProps) {
  const listRef = useRef<HTMLDivElement>(null);
  useRegisterSwipeTabs(swipeable ? { ids: items.map((i) => i.id), value, onChange } : null);

  const focusTab = (index: number) => {
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    if (!buttons?.length) return;
    const next = buttons[(index + buttons.length) % buttons.length];
    next.focus();
    next.click();
  };

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); focusTab(index + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); focusTab(index - 1); }
    else if (e.key === 'Home') { e.preventDefault(); focusTab(0); }
    else if (e.key === 'End') { e.preventDefault(); focusTab(items.length - 1); }
  };

  const segmented = variant === 'segmented';

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      className={cn(
        segmented
          ? 'grid auto-cols-fr grid-flow-col gap-1 rounded-md border border-border bg-surface-muted p-1'
          : 'hide-scrollbar flex gap-1 overflow-x-auto border-b border-border',
        className,
      )}
    >
      {items.map((item, index) => {
        const active = item.id === value;
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={idPrefix ? `${idPrefix}-tab-${item.id}` : undefined}
            aria-controls={idPrefix ? `${idPrefix}-panel-${item.id}` : undefined}
            aria-selected={active}
            aria-label={item.iconOnly ? item.label : undefined}
            title={item.iconOnly ? item.label : undefined}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={cn(
              'relative flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap text-sm font-semibold',
              'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
              segmented
                ? cn('rounded-sm px-3', active ? 'bg-accent-muted text-accent' : 'text-text-dim hover:bg-surface-elevated hover:text-text')
                : cn(
                    fill ? 'min-w-0 flex-1 px-1.5 pb-px' : 'px-3.5 pb-px',
                    active ? 'text-text' : 'text-text-dim hover:text-text',
                    "after:absolute after:inset-x-2 after:bottom-0 after:h-[3px] after:rounded-t-xs after:content-['']",
                    active ? 'after:bg-accent' : 'after:bg-transparent',
                  ),
            )}
          >
            {Icon && <Icon className={cn("h-4 w-4 shrink-0", fill && !item.iconOnly && "hidden sm:block")} aria-hidden="true" />}
            {!item.iconOnly && <span>{item.label}</span>}
            {item.count !== undefined && item.count > 0 && (
              <span
                className={cn(
                  'inline-flex h-5 min-w-5 items-center justify-center rounded-xs px-1 text-micro font-extrabold tabular-nums',
                  active && segmented ? 'bg-accent text-accent-foreground' : active ? 'bg-accent text-accent-foreground' : 'bg-surface-elevated text-text-muted',
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
