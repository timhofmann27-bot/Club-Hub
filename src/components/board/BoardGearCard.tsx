import React from 'react';
import { motion } from 'motion/react';
import { Info, Trash2 } from 'lucide-react';
import type { GearItem } from '../../types/board.ts';
import { parseMarkdown, timeAgo } from '../../lib/boardUtils.tsx';
import { haptics } from '../../lib/haptics.ts';

interface BoardGearCardProps {
  item: GearItem;
  myPersonId: number | null;
  isAdmin?: boolean;
  onDelete: (gearId: number) => void;
}

export default function BoardGearCard({
  item,
  myPersonId,
  isAdmin,
  onDelete,
}: BoardGearCardProps) {
  const canDelete = isAdmin || item.author_person_id === myPersonId;
  const isOffer = item.type === 'offer';

  const handleDelete = () => {
    haptics.lightClick();
    onDelete(item.id);
  };

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      className="group bc-panel p-4 transition-colors sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div
            className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
              isOffer
                ? 'border-success/30 bg-success/10 text-success'
                : 'border-accent/30 bg-accent/10 text-accent'
            }`}
          >
            <Info className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-micro font-black uppercase tracking-[0.16em] text-text-dim">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-micro font-bold tracking-wider ${
                  isOffer
                    ? 'border-success/30 bg-success/10 text-success'
                    : 'border-accent/30 bg-accent/10 text-accent'
                }`}
              >
                {isOffer ? 'Biete' : 'Suche'}
              </span>
              <span>·</span>
              <span className="font-semibold text-text-dim/80">{item.author_name}</span>
              <span>·</span>
              <span>{timeAgo(item.created_at)}</span>
            </div>
            <h2 className="mt-1 font-display text-lg font-bold leading-snug tracking-tight text-text">
              {item.title}
            </h2>
          </div>
        </div>

        {canDelete && (
          <button
            type="button"
            aria-label="Eintrag löschen"
            title="Löschen"
            onClick={handleDelete}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-text-dim opacity-100 transition-colors hover:bg-danger/10 hover:text-danger sm:opacity-0 sm:group-hover:opacity-100"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="mt-4 border-l-2 border-border/70 pl-4 text-text/80 sm:ml-12">
        {parseMarkdown(item.description)}
      </div>
    </motion.article>
  );
}
