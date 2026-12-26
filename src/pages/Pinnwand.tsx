import React, { useCallback, useEffect, useState } from 'react';
import PageHeader from '../components/ui/PageHeader';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import { motion, AnimatePresence } from 'motion/react';
import { CheckCircle, Info, Megaphone, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import { CardSkeleton } from '../components/ui/Skeleton';
import { useAuth } from '../contexts/AuthContext';
import { usePushRefresh } from '../lib/pushEvents.ts';
import { markPinnwandSeen } from '../hooks/useDockBadges';
import ConfirmModal from '../components/ConfirmModal';
import { submitWrite, uniqueWriteId } from '../lib/offlineWrites.ts';
import PullToRefresh from '../components/ui/PullToRefresh';
import { useOfflineWritesRefresh } from '../lib/offlineWritesSync.ts';
import { haptics } from '../lib/haptics.ts';
import { teamKey } from '../lib/teamSelection.ts';
import type { BoardPost, GearItem } from '../types/board.ts';
import BoardFilterTabs from '../components/board/BoardFilterTabs.tsx';
import BoardPostCard from '../components/board/BoardPostCard.tsx';
import BoardGearCard from '../components/board/BoardGearCard.tsx';
import BoardComposerModal from '../components/board/BoardComposerModal.tsx';
import BoardGearModal from '../components/board/BoardGearModal.tsx';

function getErrorMessage(err: unknown, fallback: string) {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export default function Pinnwand() {
  const [posts, setPosts] = useState<BoardPost[]>([]);
  const [gear, setGear] = useState<GearItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'posts' | 'gear'>('posts');
  const [showCreate, setShowCreate] = useState(false);
  const [showCreateGear, setShowCreateGear] = useState(false);
  const { currentUser, isAdmin } = useAuth();
  const myPersonId = currentUser?.id ?? null;

  const [activeCommentsPostId, setActiveCommentsPostId] = useState<number | null>(null);
  const [commentToDelete, setCommentToDelete] = useState<{
    postId: number;
    commentId: number;
    hasReplies: boolean;
  } | null>(null);

  const [lastSeenComments, setLastSeenComments] = useState<Record<number, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem(teamKey('pinnwand_last_seen_comments')) || '{}');
    } catch {
      return {};
    }
  });

  const [categoryFilter, setCategoryFilter] = useState<string>('alle');
  const [submitting, setSubmitting] = useState(false);
  const [justPosted, setJustPosted] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();

    async function loadInitial() {
      setLoading(true);
      try {
        const p = fetch('/api/board/posts', { signal: ctrl.signal, credentials: 'include' });
        const g = fetch('/api/public/gear', { signal: ctrl.signal, credentials: 'include' });
        const [pr, gr] = await Promise.all([p, g]);

        if (ctrl.signal.aborted) return;
        if (pr.ok) {
          setPosts(await pr.json());
          markPinnwandSeen();
        }
        if (gr.ok) setGear(await gr.json());
      } catch (e: unknown) {
        if ((e as { name?: string })?.name === 'AbortError') return;
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }

    loadInitial();
    return () => ctrl.abort();
  }, []);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const p = fetch('/api/board/posts', { credentials: 'include' });
      const g = fetch('/api/public/gear', { credentials: 'include' });
      const [pr, gr] = await Promise.all([p, g]);
      if (pr.ok) {
        setPosts(await pr.json());
        markPinnwandSeen();
      }
      if (gr.ok) setGear(await gr.json());
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSilent = useCallback(async () => {
    try {
      if (activeTab === 'posts') {
        const r = await fetch('/api/board/posts', { credentials: 'include' });
        if (r.ok) {
          setPosts(await r.json());
          markPinnwandSeen();
        }
      } else {
        const r = await fetch('/api/public/gear', { credentials: 'include' });
        if (r.ok) setGear(await r.json());
      }
    } catch {}
  }, [activeTab]);

  usePushRefresh(loadSilent);
  useOfflineWritesRefresh(loadSilent);

  async function handlePin(id: number) {
    try {
      const r = await fetch(`/api/board/posts/${id}/pin`, { method: 'PUT', credentials: 'include' });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.error || 'Pinnen fehlgeschlagen');
      }
      load();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Pinnen fehlgeschlagen'));
    }
  }

  const visiblePosts =
    categoryFilter === 'alle'
      ? posts
      : posts.filter(p => (p.category || 'info') === categoryFilter);

  async function handleCreatePost(data: {
    type: 'info' | 'poll';
    title: string;
    content?: string;
    options?: string[];
    category: string;
  }): Promise<void> {
    if (!data.title.trim()) {
      toast.error('Titel fehlt');
      return;
    }
    if (data.type === 'poll' && (data.options?.filter(o => o.trim()).length || 0) < 2) {
      toast.error('Mindestens 2 Antwortoptionen angeben');
      return;
    }

    setSubmitting(true);
    try {
      const body: {
        type: 'info' | 'poll';
        title: string;
        content?: string;
        options?: string[];
        category?: string;
      } = {
        type: data.type,
        title: data.title.trim(),
        category: data.category,
      };
      if (data.type === 'info' && data.content?.trim()) body.content = data.content.trim();
      if (data.type === 'poll') body.options = data.options?.filter(o => o.trim());

      const r = await fetch('/api/board/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.error || 'Fehler beim Erstellen');
      }

      haptics.success();
      setShowCreate(false);
      setJustPosted(true);
      setTimeout(() => setJustPosted(false), 1500);
      load();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Fehler beim Erstellen'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateGear(data: {
    type: 'offer' | 'request';
    title: string;
    description: string;
  }): Promise<void> {
    if (!data.title.trim() || !data.description.trim()) {
      toast.error('Bitte alle Felder ausfüllen');
      return;
    }

    setSubmitting(true);
    try {
      const r = await fetch('/api/public/gear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          type: data.type,
          title: data.title.trim(),
          description: data.description.trim(),
        }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.error || 'Fehler beim Erstellen');
      }

      haptics.success();
      setShowCreateGear(false);
      setJustPosted(true);
      setTimeout(() => setJustPosted(false), 1500);
      load();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Fehler beim Erstellen'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVote(postId: number, optionId: number) {
    const result = await submitWrite({
      id: `boardPoll:${postId}`,
      url: `/api/board/posts/${postId}/vote`,
      body: { optionId },
      queuedAt: new Date().toISOString(),
    });
    if (result.status === 'ok') {
      loadSilent();
    } else if (result.status === 'queued') {
      toast.success('Offline – Stimme wird nachgereicht');
    } else {
      toast.error(result.error);
    }
  }

  async function handleUnvote(postId: number) {
    const r = await fetch(`/api/board/posts/${postId}/vote`, { method: 'DELETE', credentials: 'include' });
    if (!r.ok) {
      toast.error((await r.json()).error || 'Fehler');
      return;
    }
    toast.success('Stimme zurückgenommen');
    loadSilent();
  }

  async function handleDelete(postId: number) {
    try {
      const r = await fetch(`/api/board/posts/${postId}`, { method: 'DELETE', credentials: 'include' });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        toast.error(err.error || 'Fehler beim Löschen');
        return;
      }
      toast.success('Gelöscht');
      setPosts(p => p.filter(x => x.id !== postId));
    } catch {
      toast.error('Verbindungsfehler');
    }
  }

  async function handleDeleteGear(gearId: number) {
    try {
      const r = await fetch(`/api/public/gear/${gearId}`, { method: 'DELETE', credentials: 'include' });
      if (!r.ok) throw new Error();
      toast.success('Gelöscht');
      setGear(g => g.filter(x => x.id !== gearId));
    } catch {
      toast.error('Fehler beim Löschen');
    }
  }

  async function handleReact(postId: number, type: 'like' | 'heart' | 'fire') {
    try {
      const r = await fetch(`/api/board/posts/${postId}/react`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      });
      if (!r.ok) {
        toast.error((await r.json()).error || 'Fehler');
        return;
      }
      loadSilent();
    } catch {
      toast.error('Verbindungsfehler');
    }
  }

  async function submitComment(postId: number, parentId: number | null = null, text?: string) {
    const commentBody = text?.trim();
    if (!commentBody) return;

    const result = await submitWrite({
      id: uniqueWriteId(`comment:${postId}`),
      url: `/api/board/posts/${postId}/comment`,
      body: parentId ? { content: commentBody, parent_id: parentId } : { content: commentBody },
      queuedAt: new Date().toISOString(),
    });

    if (result.status === 'ok') {
      haptics.lightClick();
      loadSilent();
    } else if (result.status === 'queued') {
      toast.success('Offline – Kommentar wird nachgereicht');
    } else {
      toast.error(result.error);
    }
  }

  function handleDeleteComment(postId: number, commentId: number, hasReplies: boolean) {
    setCommentToDelete({ postId, commentId, hasReplies });
  }

  async function confirmDeleteComment() {
    if (!commentToDelete) return;
    try {
      const r = await fetch(
        `/api/board/posts/${commentToDelete.postId}/comments/${commentToDelete.commentId}`,
        {
          method: 'DELETE',
          credentials: 'include',
        }
      );
      if (!r.ok) {
        toast.error((await r.json()).error || 'Fehler');
        return;
      }
      toast.success('Kommentar gelöscht');
      loadSilent();
    } catch {
      toast.error('Verbindungsfehler');
    } finally {
      setCommentToDelete(null);
    }
  }

  function toggleComments(postId: number) {
    if (activeCommentsPostId === postId) {
      setActiveCommentsPostId(null);
      return;
    }

    setActiveCommentsPostId(postId);
    const now = new Date().toISOString();
    setLastSeenComments(prev => {
      const next = { ...prev, [postId]: now };
      try {
        localStorage.setItem(teamKey('pinnwand_last_seen_comments'), JSON.stringify(next));
      } catch {}
      return next;
    });
  }

  function newCommentsCount(post: BoardPost): number {
    const lastSeen = lastSeenComments[post.id];
    if (!lastSeen) return 0;
    return (post.comments || []).filter(c => c.created_at > lastSeen).length;
  }

  const openCreate = () => {
    haptics.lightClick();
    if (activeTab === 'posts') {
      setShowCreate(true);
    } else {
      setShowCreateGear(true);
    }
  };

  return (
    <PullToRefresh onRefresh={load}>
      <div className="mx-auto max-w-3xl">
        <PageHeader
          title="Pinnwand"
          subtitle="Vereinsinfos, Abstimmungen und Materialbörse."
          actions={
            <Button icon={Plus} onClick={openCreate} aria-label={activeTab === 'posts' ? 'Neuen Beitrag erstellen' : 'Neuen Material-Eintrag erstellen'}>
              {activeTab === 'posts' ? 'Neuer Beitrag' : 'Neuer Eintrag'}
            </Button>
          }
        />

        {/* Filter Tabs */}
        <BoardFilterTabs
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          categoryFilter={categoryFilter}
          setCategoryFilter={setCategoryFilter}
          showCategoryFilters={activeTab === 'posts' && posts.length > 0}
        />

        {/* Success Alert */}
        <AnimatePresence>
          {justPosted && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="mb-5 flex items-center gap-3 rounded-xl border border-success/25 bg-success/10 p-4"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-success/25 bg-success/10">
                <CheckCircle className="h-4 w-4 text-success" />
              </div>
              <div>
                <p className="text-sm font-bold text-success">Eintrag veröffentlicht</p>
                <p className="text-xs text-success/75">Die Übersicht wurde aktualisiert.</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Content list */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map(i => (
              <div key={i} className="bc-panel p-4">
                <CardSkeleton lines={2} />
              </div>
            ))}
          </div>
        ) : activeTab === 'posts' && visiblePosts.length === 0 && !justPosted ? (
          <EmptyState
            icon={Megaphone}
            title={posts.length === 0 ? 'Noch keine Beiträge' : 'Keine Beiträge in dieser Kategorie'}
            hint={posts.length === 0 ? 'Teile eine Neuigkeit oder starte eine Umfrage.' : 'Wähle eine andere Kategorie.'}
          />
        ) : activeTab === 'gear' && gear.length === 0 && !justPosted ? (
          <EmptyState
            icon={Info}
            title="Die Materialbörse ist leer"
            hint="Biete Vereinsmaterial an oder stelle eine Suche ein."
          />
        ) : activeTab === 'posts' ? (
          <div className="space-y-3">
            <AnimatePresence initial={false}>
              {visiblePosts.map(post => (
                <BoardPostCard
                  key={post.id}
                  post={post}
                  myPersonId={myPersonId}
                  isAdmin={isAdmin}
                  isActiveComments={activeCommentsPostId === post.id}
                  newCommentsCount={newCommentsCount(post)}
                  onToggleComments={toggleComments}
                  onPin={handlePin}
                  onDelete={handleDelete}
                  onReact={handleReact}
                  onVote={handleVote}
                  onUnvote={handleUnvote}
                  onSubmitComment={submitComment}
                  onDeleteComment={handleDeleteComment}
                />
              ))}
            </AnimatePresence>
          </div>
        ) : (
          <div className="space-y-3">
            <AnimatePresence initial={false}>
              {gear.map(item => (
                <BoardGearCard
                  key={item.id}
                  item={item}
                  myPersonId={myPersonId}
                  isAdmin={isAdmin}
                  onDelete={handleDeleteGear}
                />
              ))}
            </AnimatePresence>
          </div>
        )}

        {/* Composer Modals */}
        <BoardComposerModal
          isOpen={showCreate}
          onClose={() => setShowCreate(false)}
          onSubmit={handleCreatePost}
          submitting={submitting}
        />

        <BoardGearModal
          isOpen={showCreateGear}
          onClose={() => setShowCreateGear(false)}
          onSubmit={handleCreateGear}
          submitting={submitting}
        />

        {/* Delete Comment Confirmation */}
        <ConfirmModal
          isOpen={commentToDelete !== null}
          title="Kommentar löschen"
          message={
            commentToDelete?.hasReplies
              ? 'Diesen Kommentar löschen? Antworten darauf werden ebenfalls entfernt.'
              : 'Diesen Kommentar löschen?'
          }
          confirmLabel="Löschen"
          onConfirm={confirmDeleteComment}
          onCancel={() => setCommentToDelete(null)}
        />
      </div>
    </PullToRefresh>
  );
}
