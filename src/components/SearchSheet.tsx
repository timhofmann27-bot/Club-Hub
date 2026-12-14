import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Calendar, UserCircle, Pin, X, Loader2 } from 'lucide-react';
import Sheet from './ui/Sheet';

interface SearchResults {
  events: { id: number; title: string; date: string; type: string; location: string | null }[];
  persons: { id: number; name: string; username: string | null; avatar_url: string | null }[];
  posts: { id: number; title: string; type: string; category: string | null; snippet: string; author_name: string; created_at: string }[];
}

interface SearchSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

const EMPTY: SearchResults = { events: [], persons: [], posts: [] };

/**
 * Globale Suche (Mobile-Plan 3.1): Bottom-Sheet auf dem Sheet-Primitiv,
 * debounced über /api/search — Aktionen, Personen, Pinnwand.
 */
export default function SearchSheet({ isOpen, onClose }: SearchSheetProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResults>(EMPTY);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const latestQuery = useRef('');

  // Autofokus, sobald das Sheet geöffnet ist (nach der Slide-Animation).
  useEffect(() => {
    if (!isOpen) return;
    const t = setTimeout(() => inputRef.current?.focus(), 150);
    return () => clearTimeout(t);
  }, [isOpen]);

  useEffect(() => {
    latestQuery.current = query.trim();
  }, [query]);

  // Debounced Suche (250ms, min. 2 Zeichen).
  useEffect(() => {
    if (!isOpen) return;
    const q = query.trim();
    if (q.length < 2) {
      setResults(EMPTY);
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          if (latestQuery.current === q) setResults(data);
        }
      } catch {
        // Offline — Ergebnisse bleiben leer, kein Fehler nötig.
      } finally {
        if (latestQuery.current === q) setLoading(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, isOpen]);

  const total = results.events.length + results.persons.length + results.posts.length;

  const go = (path: string) => {
    onClose();
    navigate(path);
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      position="bottom"
      desktopCenter
      panelClassName="px-5 pb-8 sm:px-6"
    >
      <div className="mb-4">
        <p className="bc-label mb-1">Schnellsuche</p>
        <h2 className="font-display text-xl font-bold text-text">Suche</h2>
      </div>

      <div className="relative">
        <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-text-dim" aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Aktionen, Personen, Beiträge…"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Suchbegriff"
          className="min-h-12 w-full rounded-md border border-border bg-surface-elevated py-3 pl-11 pr-12 text-base text-text transition-[border-color,box-shadow] placeholder:text-text-dim/80 focus:border-accent/70 focus:outline-none focus:ring-2 focus:ring-accent/25"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Suche löschen"
            className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-text-dim transition-colors hover:text-text"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="mt-4 space-y-5">
        {loading && (
          <div className="flex justify-center py-6" aria-live="polite">
            <Loader2 className="h-5 w-5 animate-spin text-text-dim" />
          </div>
        )}

        {!loading && query.trim().length >= 2 && total === 0 && (
          <p className="rounded-md border border-dashed border-border-strong py-6 text-center text-sm text-text-dim">Keine Treffer für „{query.trim()}“</p>
        )}

        {!loading && results.events.length > 0 && (
          <section>
            <p className="bc-label mb-2">Aktionen</p>
            <div className="space-y-1.5">
              {results.events.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => go(`/events/${ev.id}`)}
                  className="flex min-h-14 w-full items-center gap-3 rounded-md border border-border bg-surface-elevated/60 px-3 py-2.5 text-left transition-colors hover:border-border-strong hover:bg-surface-elevated active:scale-[0.99]"
                >
                  <Calendar className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-text">{ev.title}</span>
                    <span className="block truncate text-xs text-text-dim">
                      {ev.date
                        ? new Date(ev.date).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })
                        : ''}
                      {ev.location ? ` · ${ev.location}` : ''}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {!loading && results.persons.length > 0 && (
          <section>
            <p className="bc-label mb-2">Personen</p>
            <div className="space-y-1.5">
              {results.persons.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => go(`/profil/${p.id}`)}
                  className="flex min-h-14 w-full items-center gap-3 rounded-md border border-border bg-surface-elevated/60 px-3 py-2.5 text-left transition-colors hover:border-border-strong hover:bg-surface-elevated active:scale-[0.99]"
                >
                  <UserCircle className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-text">{p.name}</span>
                    {p.username && <span className="block truncate text-xs text-text-dim">@{p.username}</span>}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {!loading && results.posts.length > 0 && (
          <section>
            <p className="bc-label mb-2">Pinnwand</p>
            <div className="space-y-1.5">
              {results.posts.map((post) => (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => go('/pinnwand')}
                  className="flex min-h-14 w-full items-center gap-3 rounded-md border border-border bg-surface-elevated/60 px-3 py-2.5 text-left transition-colors hover:border-border-strong hover:bg-surface-elevated active:scale-[0.99]"
                >
                  <Pin className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-text">{post.title || 'Beitrag'}</span>
                    {post.snippet && <span className="block truncate text-xs text-text-dim">{post.snippet}</span>}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </Sheet>
  );
}
