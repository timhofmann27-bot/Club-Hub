import React from 'react';
import { CheckCircle } from 'lucide-react';
import type { PollOption } from '../../types/board.ts';
import { haptics } from '../../lib/haptics.ts';

interface BoardPollProps {
  postId: number;
  options: PollOption[];
  isAdmin?: boolean;
  onVote: (postId: number, optionId: number) => void;
  onUnvote: (postId: number) => void;
}

export default function BoardPoll({
  postId,
  options,
  isAdmin,
  onVote,
  onUnvote,
}: BoardPollProps) {
  const totalVotes = options.reduce((sum, opt) => sum + opt.vote_count, 0);
  const myVoteId = options.find(opt => opt.i_voted)?.id;

  const handleOptionClick = (optionId: number) => {
    haptics.lightClick();
    onVote(postId, optionId);
  };

  const handleUnvoteClick = () => {
    haptics.lightClick();
    onUnvote(postId);
  };

  return (
    <div className="mt-4 space-y-2 sm:ml-12">
      {options.map(opt => {
        const pct = totalVotes > 0 ? Math.round((opt.vote_count / totalVotes) * 100) : 0;
        const voted = opt.id === myVoteId;
        const voterNames = isAdmin && opt.voters?.length ? opt.voters.map(v => v.name).join(', ') : '';

        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => handleOptionClick(opt.id)}
            className={`relative w-full overflow-hidden rounded-xl border text-left transition-all ${
              voted
                ? 'border-accent/60 bg-accent/10'
                : 'border-border bg-surface-elevated hover:border-text/30 hover:bg-surface-elevated/80'
            }`}
          >
            {/* Percentage fill bar */}
            <div
              className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                voted ? 'bg-accent/20' : 'bg-surface-muted/80'
              }`}
              style={{ width: `${pct}%` }}
            />

            <div className="relative flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  {voted && <CheckCircle className="h-4 w-4 shrink-0 text-accent" />}
                  <span className={`truncate text-sm font-semibold ${voted ? 'text-accent' : 'text-text'}`}>
                    {opt.label}
                  </span>
                </div>
                {voterNames && (
                  <p className="mt-1 truncate text-micro font-medium text-text-dim">
                    Stimmen: {voterNames}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2 font-mono text-micro font-bold text-text-dim">
                <span className={voted ? 'text-accent' : ''}>{pct}%</span>
                <span className="text-text/25">·</span>
                <span>{opt.vote_count}</span>
              </div>
            </div>
          </button>
        );
      })}

      <div className="flex items-center justify-between pt-1 text-micro text-text-dim">
        <span className="font-medium">{totalVotes} Stimmen gesamt</span>
        {myVoteId && (
          <button
            type="button"
            onClick={handleUnvoteClick}
            className="font-bold text-accent hover:underline focus:outline-none"
          >
            Stimme zurücknehmen
          </button>
        )}
      </div>
    </div>
  );
}
