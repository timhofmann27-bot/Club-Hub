import React, { useState } from 'react';
import { motion } from 'motion/react';
import { BarChart2, Info, Plus, X } from 'lucide-react';
import Sheet from '../ui/Sheet';
import { useEventTypes } from '../../lib/eventTypeStore';
import { visibleBoardCategories } from '../../lib/boardUtils.tsx';
import { haptics } from '../../lib/haptics.ts';

interface BoardComposerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: {
    type: 'info' | 'poll';
    title: string;
    content?: string;
    options?: string[];
    category: string;
  }) => Promise<void>;
  submitting: boolean;
}

export default function BoardComposerModal({
  isOpen,
  onClose,
  onSubmit,
  submitting,
}: BoardComposerModalProps) {
  const categories = visibleBoardCategories(useEventTypes().types);
  const [form, setForm] = useState({
    type: 'info' as 'info' | 'poll',
    title: '',
    content: '',
    options: ['', ''],
    category: 'info' as string,
  });

  const handleTypeChange = (type: 'info' | 'poll') => {
    haptics.lightClick();
    setForm(f => ({ ...f, type }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      type: form.type,
      title: form.title,
      content: form.type === 'info' ? form.content : undefined,
      options: form.type === 'poll' ? form.options : undefined,
      category: form.category,
    });
    // Reset upon submit
    setForm({
      type: 'info',
      title: '',
      content: '',
      options: ['', ''],
      category: 'info',
    });
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      position="bottom"
      desktopCenter
      panelClassName="px-5 pb-8 sm:px-6"
    >
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <p className="bc-label">Pinnwand</p>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-text">Neuer Beitrag</h2>
        </div>
        <button
          type="button"
          aria-label="Schließen"
          onClick={onClose}
          className="flex h-11 w-11 items-center justify-center rounded-xl text-text-dim transition-colors hover:bg-surface-elevated hover:text-text"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Type toggle */}
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface-elevated p-1">
          {(['info', 'poll'] as const).map(type => (
            <button
              key={type}
              type="button"
              onClick={() => handleTypeChange(type)}
              className={`flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 text-micro font-black uppercase tracking-[0.16em] transition-all ${
                form.type === type
                  ? 'border-border bg-surface text-text shadow-sm'
                  : 'border-transparent text-text-dim hover:text-text'
              }`}
            >
              {type === 'poll' ? <BarChart2 className="h-3.5 w-3.5" /> : <Info className="h-3.5 w-3.5" />}
              {type === 'poll' ? 'Umfrage' : 'Info'}
            </button>
          ))}
        </div>

        {/* Category selector */}
        <div>
          <label className="mb-1.5 block text-micro font-black uppercase tracking-[0.18em] text-text-dim">
            Kategorie
          </label>
          <select
            value={form.category}
            onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
            className="min-h-11 w-full rounded-xl border border-border bg-surface-elevated px-4 text-base font-semibold text-text outline-none focus:border-accent/50"
          >
            {categories.map(cat => (
              <option key={cat.key} value={cat.key}>
                {cat.label}
              </option>
            ))}
          </select>
        </div>

        {/* Title */}
        <div>
          <label className="mb-1.5 block text-micro font-black uppercase tracking-[0.18em] text-text-dim">
            {form.type === 'poll' ? 'Frage' : 'Titel'}
          </label>
          <input
            className="min-h-11 w-full rounded-xl border border-border bg-surface-elevated px-4 text-base font-semibold text-text placeholder:text-text-dim focus:border-accent/50 focus:outline-none"
            placeholder={form.type === 'poll' ? 'Frage stellen...' : 'Titel / Betreff...'}
            value={form.title}
            onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
            maxLength={200}
            required
          />
        </div>

        {/* Info content */}
        {form.type === 'info' && (
          <div>
            <label className="mb-1.5 block text-micro font-black uppercase tracking-[0.18em] text-text-dim">
              Inhalt (optional)
            </label>
            <textarea
              className="w-full resize-none rounded-xl border border-border bg-surface-elevated px-4 py-3 text-base text-text placeholder:text-text-dim focus:border-accent/50 focus:outline-none"
              placeholder="Nachricht verfassen..."
              rows={4}
              value={form.content}
              onChange={e => setForm(f => ({ ...f, content: e.target.value }))}
              maxLength={2000}
            />
          </div>
        )}

        {/* Poll options */}
        {form.type === 'poll' && (
          <div className="space-y-2">
            <label className="block text-micro font-black uppercase tracking-[0.18em] text-text-dim">
              Antwortoptionen
            </label>
            {form.options.map((option, index) => (
              <div key={index} className="flex gap-2">
                <input
                  className="min-h-11 flex-1 rounded-xl border border-border bg-surface-elevated px-4 text-base font-medium text-text placeholder:text-text-dim focus:border-accent/50 focus:outline-none"
                  placeholder={`Option ${index + 1}`}
                  value={option}
                  onChange={e => {
                    const options = [...form.options];
                    options[index] = e.target.value;
                    setForm(f => ({ ...f, options }));
                  }}
                  maxLength={200}
                />
                {form.options.length > 2 && (
                  <button
                    type="button"
                    aria-label="Option entfernen"
                    onClick={() => {
                      haptics.lightClick();
                      setForm(f => ({ ...f, options: f.options.filter((_, i) => i !== index) }));
                    }}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-dim transition-colors hover:bg-danger/10 hover:text-danger"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}

            {form.options.length < 10 && (
              <button
                type="button"
                onClick={() => {
                  haptics.lightClick();
                  setForm(f => ({ ...f, options: [...f.options, ''] }));
                }}
                className="flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-bold text-accent transition-colors hover:bg-accent/10"
              >
                <Plus className="h-3.5 w-3.5" />
                Option hinzufügen
              </button>
            )}
          </div>
        )}

        {form.type === 'info' && (
          <p className="rounded-xl border border-border bg-surface-muted/60 px-3.5 py-2.5 text-xs leading-relaxed text-text-dim">
            Formatierung: <b>**fett**</b>, <i>*kursiv*</i> oder <b>- Punkt</b> für Aufzählungen.
          </p>
        )}

        <motion.button
          whileTap={{ scale: 0.98 }}
          type="submit"
          disabled={submitting}
          className="min-h-11 w-full rounded-xl bg-accent px-4 text-micro font-black uppercase tracking-[0.2em] text-accent-foreground transition-colors hover:bg-accent/90 disabled:opacity-50"
        >
          {submitting ? 'Wird erstellt...' : 'Veröffentlichen'}
        </motion.button>
      </form>
    </Sheet>
  );
}
