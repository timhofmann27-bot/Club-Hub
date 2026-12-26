import React from 'react';
import type { EventTypeDef } from './eventTypes.ts';
import type { BoardCategory } from '../types/board.ts';

export const BOARD_CATEGORIES: BoardCategory[] = [
  { key: 'info', label: 'Info' },
  { key: 'sport', label: 'Sport' },
  { key: 'demo', label: 'Demo' },
  { key: 'orga', label: 'Orga' },
  { key: 'sonstiges', label: 'Sonstiges' },
];

/** „Demo“ nur anbieten, wenn der Verein diese Terminart nutzt. */
export function visibleBoardCategories(types: EventTypeDef[]): BoardCategory[] {
  return BOARD_CATEGORIES.filter((c) => c.key !== 'demo' || types.some((t) => t.key === 'demo' && t.active));
}

export const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  BOARD_CATEGORIES.map(c => [c.key, c.label])
);

/**
 * Kategorie-Farben aus den Theme-Tokens (folgen damit jedem Shop-Theme):
 * info → info · sport → sport · demo → danger · orga → accent ·
 * sonstiges → neutral.
 */
export function getCategoryChipStyle(category?: string | null): { chipClass: string; dotClass: string } {
  switch (category) {
    case 'info':
      return { chipClass: 'border-info/45 bg-info/12 text-info', dotClass: 'bg-info' };
    case 'sport':
      return { chipClass: 'border-sport/45 bg-sport/12 text-sport', dotClass: 'bg-sport' };
    case 'demo':
      return { chipClass: 'border-danger/45 bg-danger/12 text-danger', dotClass: 'bg-danger' };
    case 'sonstiges':
      return { chipClass: 'border-border-strong bg-surface-elevated text-text-muted', dotClass: 'bg-text-dim' };
    case 'orga':
    default:
      return { chipClass: 'border-accent/45 bg-accent/12 text-accent', dotClass: 'bg-accent' };
  }
}

export function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Gerade eben';
  if (mins < 60) return `vor ${mins} Min.`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `vor ${hrs} Std.`;
  return `vor ${Math.floor(hrs / 24)} Tagen`;
}

export function parseMarkdown(text: string): React.ReactNode[] {
  const lines = text.split('\n');
  const elements: React.ReactNode[] = [];
  let inList = false;
  let listItems: React.ReactNode[] = [];

  const parseInline = (str: string): React.ReactNode[] => {
    const parts = str.split(/(\*\*.*?\*\*|\*.*?\*)/g);
    return parts.map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={i} className="font-bold text-text">{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith('*') && part.endsWith('*')) {
        return <em key={i} className="italic text-text/85">{part.slice(1, -1)}</em>;
      }
      return part;
    });
  };

  lines.forEach((line, index) => {
    const trimmed = line.trim();

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      if (!inList) {
        inList = true;
        listItems = [];
      }
      listItems.push(
        <li key={listItems.length} className="ml-5 list-disc pl-1 text-sm leading-relaxed text-text/75">
          {parseInline(trimmed.substring(2))}
        </li>
      );
      return;
    }

    if (inList) {
      elements.push(
        <ul key={`list-${index}`} className="my-2 space-y-1">
          {listItems}
        </ul>
      );
      inList = false;
    }

    if (trimmed === '') {
      elements.push(<div key={`space-${index}`} className="h-2" />);
      return;
    }

    elements.push(
      <p key={`p-${index}`} className="mb-2 text-sm leading-relaxed text-text/75">
        {parseInline(line)}
      </p>
    );
  });

  if (inList) {
    elements.push(
      <ul key="list-end" className="my-2 space-y-1">
        {listItems}
      </ul>
    );
  }

  return elements;
}

const markdownCache = new Map<string, React.ReactNode[]>();
const MARKDOWN_CACHE_MAX = 500;

export function parseMarkdownCached(text: string): React.ReactNode[] {
  const cached = markdownCache.get(text);
  if (cached) return cached;
  const result = parseMarkdown(text);
  if (markdownCache.size >= MARKDOWN_CACHE_MAX) markdownCache.clear();
  markdownCache.set(text, result);
  return result;
}
