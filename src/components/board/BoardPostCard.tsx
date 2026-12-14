import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  BarChart2,
  Flame,
  Heart,
  Info,
  MessageSquare,
  Pin,
  Reply,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import type { BoardPost, PostComment } from '../../types/board.ts';
import { CATEGORY_LABELS, getCategoryChipStyle, parseMarkdownCached, timeAgo } from '../../lib/boardUtils.tsx';
import { haptics } from '../../lib/haptics.ts';
import BoardPoll from './BoardPoll.tsx';

interface BoardPostCardProps {
  post: BoardPost;
  myPersonId: number | null;
  isAdmin?: boolean;
  isActiveComments: boolean;
  newCommentsCount: number;
  onToggleComments: (postId: number) => void;
  onPin: (postId: number) => void;
  onDelete: (postId: number) => void;
  onReact: (postId: number, type: 'like' | 'heart' | 'fire') => void;
  onVote: (postId: number, optionId: number) => void;
  onUnvote: (postId: number) => void;
  onSubmitComment: (postId: number, parentId?: number | null, text?: string) => void;
  onDeleteComment: (postId: number, commentId: number, hasReplies: boolean) => void;
}

export default function BoardPostCard({
  post,
  myPersonId,
  isAdmin,
  isActiveComments,
  newCommentsCount,
  onToggleComments,
  onPin,
  onDelete,
  onReact,
  onVote,
  onUnvote,
  onSubmitComment,
  onDeleteComment,
}: BoardPostCardProps) {
  const [commentText, setCommentText] = useState('');
  const [replyTo, setReplyTo] = useState<{ commentId: number; author: string } | null>(null);
  const [replyText, setReplyText] = useState('');

  const isPoll = post.type === 'poll';
  const canDelete = isAdmin || post.author_person_id === myPersonId;
  const isPinned = !!post.is_pinned;
  const categoryStyle = getCategoryChipStyle(post.category);

  const handleReactClick = (type: 'like' | 'heart' | 'fire') => {
    haptics.lightClick();
    onReact(post.id, type);
  };

  const handleToggleCommentsClick = () => {
    haptics.lightClick();
    onToggleComments(post.id);
  };

  const handleSendComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    onSubmitComment(post.id, null, commentText);
    setCommentText('');
  };

  const handleSendReply = (e: React.FormEvent, parentId: number) => {
    e.preventDefault();
    if (!replyText.trim()) return;
    onSubmitComment(post.id, parentId, replyText);
    setReplyText('');
    setReplyTo(null);
  };

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      className={`group bc-panel p-4 transition-colors sm:p-6 ${isPinned ? 'border-accent/40' : ''}`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div
            className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
              isPoll
                ? 'border-accent/30 bg-accent/10 text-accent'
                : 'border-border bg-surface-elevated text-text-dim'
            }`}
          >
            {isPoll ? <BarChart2 className="h-4 w-4" /> : <Info className="h-4 w-4" />}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-text-dim">
              {/* Category chip */}
              {post.category && (
                <span className={`bc-sticker ${categoryStyle.chipClass}`}>
                  {CATEGORY_LABELS[post.category] ?? post.category}
                </span>
              )}
              <span>{isPoll ? 'Umfrage' : 'Info'}</span>
              <span>·</span>
              <span className="font-semibold text-text-muted">{post.author_name}</span>
              <span>·</span>
              <span>{timeAgo(post.created_at)}</span>
              {isPinned && (
                <span className="bc-sticker border-transparent bg-accent text-accent-foreground">
                  <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                  Angepinnt
                </span>
              )}
            </div>

            <h2 className="mt-1.5 font-display text-lg font-bold leading-snug sm:text-xl text-text">
              {post.title}
            </h2>
          </div>
        </div>

        {/* Action buttons (Pin, Delete) */}
        <div className="flex shrink-0 items-center gap-1">
          {isAdmin && (
            <button
              type="button"
              aria-label={isPinned ? 'Beitrag lösen' : 'Beitrag anpinnen'}
              title={isPinned ? 'Lösen' : 'Anpinnen'}
              onClick={() => {
                haptics.lightClick();
                onPin(post.id);
              }}
              className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors hover:bg-accent/15 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 ${
                isPinned ? 'text-accent opacity-100' : 'text-text-dim hover:text-accent opacity-100 sm:opacity-0'
              }`}
            >
              <Pin className="h-4 w-4" />
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              aria-label="Beitrag löschen"
              title="Löschen"
              onClick={() => {
                haptics.lightClick();
                onDelete(post.id);
              }}
              className="flex h-11 w-11 items-center justify-center rounded-xl text-text-dim opacity-100 transition-colors hover:bg-danger/10 hover:text-danger sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Body: Markdown Content */}
      {post.type === 'info' && post.content && (
        <div className="mt-4 leading-relaxed text-text-muted sm:ml-[3.25rem]">
          {parseMarkdownCached(post.content)}
        </div>
      )}

      {/* Body: Poll Options */}
      {post.type === 'poll' && post.options && (
        <BoardPoll
          postId={post.id}
          options={post.options}
          isAdmin={isAdmin}
          onVote={onVote}
          onUnvote={onUnvote}
        />
      )}

      {/* Footer: Reactions & Comments */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3">
        <div className="flex items-center gap-2">
          {[
            { type: 'like' as const, icon: ThumbsUp, label: 'Gefällt mir', active: 'border-success/45 bg-success/10 text-success' },
            { type: 'heart' as const, icon: Heart, label: 'Herz', active: 'border-danger/45 bg-danger/12 text-danger' },
            { type: 'fire' as const, icon: Flame, label: 'Feuer', active: 'border-warning/45 bg-warning/12 text-warning' },
          ].map(({ type, icon: Icon, active, label }) => (
            <button
              key={type}
              type="button"
              title={label}
              aria-label={`${label}: ${post.reactions?.[type] ?? 0}`}
              onClick={() => handleReactClick(type)}
              aria-pressed={post.my_reaction === type}
              className={`flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-all active:scale-95 ${
                post.my_reaction === type
                  ? active
                  : 'border-border bg-surface-elevated text-text-dim hover:text-text'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{post.reactions?.[type] ?? 0}</span>
            </button>
          ))}

          <button
            type="button"
            onClick={handleToggleCommentsClick}
            aria-expanded={isActiveComments}
            className={`relative flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-all active:scale-95 ${
              isActiveComments
                ? 'border-accent/50 bg-accent/10 text-accent shadow-sm'
                : 'border-border bg-surface-elevated text-text-dim hover:text-text'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>{post.comments?.length || 0}</span>
            {newCommentsCount > 0 && (
              <span
                className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-xs bg-accent px-1 font-display text-micro font-extrabold text-accent-foreground"
                title={`${newCommentsCount} neue Kommentare`}
              >
                {newCommentsCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Expandable Comments Drawer */}
      <AnimatePresence>
        {isActiveComments && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-4 space-y-3 border-t border-border/70 pt-4 sm:ml-12">
              <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1 [scrollbar-width:thin]">
                {(!post.comments || post.comments.length === 0) ? (
                  <p className="py-2 text-xs text-text-dim">Noch keine Kommentare vorhanden.</p>
                ) : (
                  (() => {
                    const topLevel = post.comments.filter(c => !c.parent_id);
                    const replies: Record<number, PostComment[]> = {};
                    for (const c of post.comments) {
                      if (c.parent_id) (replies[c.parent_id] ||= []).push(c);
                    }

                    return topLevel.map(comment => (
                      <div key={comment.id} className="space-y-2">
                        {/* Top-Level Comment */}
                        <div className="group/comment rounded-xl border border-border/70 bg-surface-elevated p-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-micro font-black uppercase tracking-[0.14em] text-text-dim">
                              {comment.author_name} · {timeAgo(comment.created_at)}
                            </p>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                aria-label="Auf Kommentar antworten"
                                onClick={() => {
                                  haptics.lightClick();
                                  setReplyTo(prev =>
                                    prev?.commentId === comment.id
                                      ? null
                                      : { commentId: comment.id, author: comment.author_name }
                                  );
                                  setReplyText('');
                                }}
                                className={`flex min-h-11 items-center gap-1 rounded-lg px-2 text-micro font-bold uppercase tracking-wider transition-colors ${
                                  replyTo?.commentId === comment.id
                                    ? 'text-accent'
                                    : 'text-text-dim hover:text-accent'
                                }`}
                              >
                                <Reply className="h-3 w-3" />
                                Antworten
                              </button>
                              {(isAdmin || comment.person_id === myPersonId) && (
                                <button
                                  type="button"
                                  aria-label="Kommentar löschen"
                                  onClick={() => {
                                    haptics.lightClick();
                                    onDeleteComment(
                                      post.id,
                                      comment.id,
                                      (replies[comment.id] || []).length > 0
                                    );
                                  }}
                                  className="flex h-11 w-11 items-center justify-center rounded-lg text-text-dim transition-colors hover:bg-danger/10 hover:text-danger sm:opacity-0 sm:group-hover/comment:opacity-100"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="mt-1 text-sm leading-relaxed text-text/80">{comment.content}</p>

                          {/* Reply Form */}
                          {replyTo?.commentId === comment.id && (
                            <form
                              onSubmit={e => handleSendReply(e, comment.id)}
                              className="mt-2.5 flex gap-2"
                            >
                              <input
                                type="text"
                                placeholder={`Antwort an ${comment.author_name}...`}
                                value={replyText}
                                onChange={e => setReplyText(e.target.value)}
                                onKeyDown={e => {
                                  if (e.key === 'Enter' && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSendReply(e, comment.id);
                                  }
                                }}
                                className="min-h-11 flex-1 rounded-xl border border-accent/40 bg-surface px-3 text-base text-text placeholder:text-text-dim focus:border-accent/70 focus:outline-none"
                                maxLength={1000}
                                autoFocus
                              />
                              <button
                                type="submit"
                                disabled={!replyText.trim()}
                                className="min-h-11 shrink-0 rounded-xl bg-accent px-3.5 text-micro font-black uppercase tracking-[0.16em] text-accent-foreground transition-colors hover:bg-accent/90 disabled:opacity-40"
                              >
                                Antworten
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyTo(null);
                                  setReplyText('');
                                }}
                                className="min-h-11 shrink-0 rounded-xl border border-border px-3 text-micro font-black uppercase tracking-[0.16em] text-text-dim transition-colors hover:text-text"
                              >
                                Abbrechen
                              </button>
                            </form>
                          )}
                        </div>

                        {/* 1-Level Replies */}
                        {(replies[comment.id] || []).map(reply => (
                          <div
                            key={reply.id}
                            className="group/comment ml-4 rounded-xl border-l-2 border-accent/40 bg-surface-muted/60 p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-micro font-black uppercase tracking-[0.14em] text-text-dim">
                                <span className="text-accent"></span>{reply.author_name} · {timeAgo(reply.created_at)}
                              </p>
                              {(isAdmin || reply.person_id === myPersonId) && (
                                <button
                                  type="button"
                                  aria-label="Antwort löschen"
                                  onClick={() => {
                                    haptics.lightClick();
                                    onDeleteComment(post.id, reply.id, false);
                                  }}
                                  className="flex h-11 w-11 items-center justify-center rounded-lg text-text-dim transition-colors hover:bg-danger/10 hover:text-danger sm:opacity-0 sm:group-hover/comment:opacity-100"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                            <p className="mt-1 text-sm leading-relaxed text-text/80">{reply.content}</p>
                          </div>
                        ))}
                      </div>
                    ));
                  })()
                )}
              </div>

              {/* Add Top-Level Comment Form */}
              <form onSubmit={handleSendComment} className="flex gap-2">
                <textarea
                  placeholder="Kommentar schreiben..."
                  value={commentText}
                  onChange={e => setCommentText(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendComment(e);
                    }
                  }}
                  rows={1}
                  className="min-h-11 max-h-32 flex-1 resize-y rounded-xl border border-border bg-surface-elevated px-3.5 py-3 text-base text-text placeholder:text-text-dim focus:border-accent/50 focus:outline-none"
                  maxLength={1000}
                />
                <button
                  type="submit"
                  disabled={!commentText.trim()}
                  className="min-h-11 shrink-0 rounded-xl bg-accent px-4 text-micro font-black uppercase tracking-[0.18em] text-accent-foreground transition-colors hover:bg-accent/90 disabled:opacity-40"
                >
                  Senden
                </button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.article>
  );
}
