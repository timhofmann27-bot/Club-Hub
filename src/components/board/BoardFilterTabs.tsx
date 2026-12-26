import React from 'react';
import { useEventTypes } from '../../lib/eventTypeStore';
import { visibleBoardCategories } from '../../lib/boardUtils.tsx';
import { haptics } from '../../lib/haptics.ts';
import Tabs from '../ui/Tabs';
import { cn } from '../../lib/utils';

interface BoardFilterTabsProps {
  activeTab: 'posts' | 'gear';
  setActiveTab: (tab: 'posts' | 'gear') => void;
  categoryFilter: string;
  setCategoryFilter: (cat: string) => void;
  showCategoryFilters: boolean;
}

export default function BoardFilterTabs({
  activeTab,
  setActiveTab,
  categoryFilter,
  setCategoryFilter,
  showCategoryFilters,
}: BoardFilterTabsProps) {
  const categories = visibleBoardCategories(useEventTypes().types);
  const handleTabChange = (tab: 'posts' | 'gear') => {
    haptics.lightClick();
    setActiveTab(tab);
  };

  const handleCategoryChange = (cat: string) => {
    haptics.lightClick();
    setCategoryFilter(cat);
  };

  const chip = (active: boolean) =>
    cn(
      'inline-flex min-h-11 shrink-0 items-center rounded-full border px-3.5 text-sm font-medium transition-colors',
      active ? 'border-accent/30 bg-accent-muted text-accent' : 'border-border bg-surface-muted text-text-dim hover:text-text',
    );

  return (
    <div className="mb-5 space-y-3">
      <Tabs
        variant="segmented"
        label="Bereich der Pinnwand"
        swipeable
        items={[
          { id: 'posts', label: 'Neuigkeiten' },
          { id: 'gear', label: 'Material' },
        ]}
        value={activeTab}
        onChange={(id) => handleTabChange(id as 'posts' | 'gear')}
      />

      {showCategoryFilters && (
        <div className="hide-scrollbar -mx-[var(--page-gutter)] flex gap-1.5 overflow-x-auto px-[var(--page-gutter)]" role="group" aria-label="Nach Kategorie filtern">
          <button type="button" aria-pressed={categoryFilter === 'alle'} onClick={() => handleCategoryChange('alle')} className={chip(categoryFilter === 'alle')}>
            Alle
          </button>
          {categories.map((cat) => (
            <button key={cat.key} type="button" aria-pressed={categoryFilter === cat.key} onClick={() => handleCategoryChange(cat.key)} className={chip(categoryFilter === cat.key)}>
              {cat.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
