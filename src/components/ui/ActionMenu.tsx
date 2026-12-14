import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';

export interface ActionMenuItem {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

interface ActionMenuProps {
  items: ActionMenuItem[];
  align?: 'start' | 'end';
  triggerLabel?: string;
  triggerTitle?: string;
}

export default function ActionMenu({ items, align = 'end', triggerLabel, triggerTitle }: ActionMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [triggerRect, setTriggerRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const handleTriggerClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setTriggerRect(e.currentTarget.getBoundingClientRect());
    setIsOpen((o) => !o);
  };

  const handleClose = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    setIsOpen(false);
    setTriggerRect(null);
  };

  const handleItemClick = (onClick: () => void, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsOpen(false);
    setTriggerRect(null);
    onClick();
  };

  const renderMenu = () => {
    if (!isOpen || !triggerRect) return null;

    const { top, left, right, bottom, height, width } = triggerRect;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const menuWidth = 176; // min-w-[11rem] = 11 * 16px = 176px
    const menuHeight = items.length * 44 + 8; // rough estimate: 44px per item + padding

    // Calculate position to keep menu in viewport
    let menuLeft: number;
    if (align === 'end') {
      // Rechte Kante des Menüs bündig zur rechten Kante des Auslösers
      // (vorher lag die LINKE Menükante dort → Menü ragte nach rechts raus).
      menuLeft = Math.max(8, Math.min(right - menuWidth, viewportWidth - menuWidth - 8));
    } else {
      menuLeft = Math.max(left, 8);
    }

    // Check if menu would overflow bottom, flip upward if needed
    const spaceBelow = viewportHeight - bottom;
    const spaceAbove = top;
    const menuTop = spaceBelow >= menuHeight ? bottom + 4 : top - menuHeight - 4;

    return createPortal(
      <div className="fixed inset-0 z-[100]" aria-hidden="true" onClick={handleClose} />,
      document.body,
    ) as React.ReactNode;
  };

  const renderDropdown = () => {
    if (!isOpen || !triggerRect) return null;

    const { top, left, right, bottom, height, width } = triggerRect;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const menuWidth = 176; // min-w-[11rem] = 11 * 16px = 176px
    const menuHeight = items.length * 44 + 8; // rough estimate

    let menuLeft: number;
    if (align === 'end') {
      // Rechte Kante des Menüs bündig zur rechten Kante des Auslösers
      // (vorher lag die LINKE Menükante dort → Menü ragte nach rechts raus).
      menuLeft = Math.max(8, Math.min(right - menuWidth, viewportWidth - menuWidth - 8));
    } else {
      menuLeft = Math.max(left, 8);
    }

    const spaceBelow = viewportHeight - bottom;
    const spaceAbove = top;
    const menuTop = spaceBelow >= menuHeight ? bottom + 4 : top - menuHeight - 4;

    return createPortal(
      <div
        role="menu"
        className="min-w-[11rem] rounded-md border border-border-strong bg-surface-elevated py-1 shadow-overlay"
        style={{
          position: 'fixed',
          left: menuLeft,
          top: menuTop,
          zIndex: 101,
        }}
      >
        {items.map((item, i) => {
          const Icon = item.icon;
          return (
            <button
              key={i}
              role="menuitem"
              type="button"
              disabled={item.disabled}
              onClick={(e) => handleItemClick(item.onClick, e)}
              className={`flex min-h-11 w-full items-center gap-2.5 px-3.5 text-xs font-bold transition-colors ${
                item.danger
                  ? 'text-danger hover:bg-danger/10'
                  : 'text-text-dim hover:bg-surface-muted hover:text-text'
              } disabled:cursor-not-allowed disabled:opacity-30`}
            >
              {Icon && <Icon className="w-4 h-4 shrink-0" />}
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>,
      document.body,
    );
  };

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        aria-label={triggerLabel ?? 'Optionen'}
        title={triggerTitle ?? 'Optionen'}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        disabled={items.every((i) => i.disabled)}
        onClick={handleTriggerClick}
        className="flex h-11 w-11 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-surface-elevated hover:text-text active:scale-95 disabled:cursor-not-allowed disabled:opacity-30"
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>
      {renderMenu()}
      {renderDropdown()}
    </div>
  );
}