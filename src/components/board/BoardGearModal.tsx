import React, { useState } from 'react';
import { motion } from 'motion/react';
import { X } from 'lucide-react';
import Sheet from '../ui/Sheet';
import { haptics } from '../../lib/haptics.ts';

interface BoardGearModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: {
    type: 'offer' | 'request';
    title: string;
    description: string;
  }) => Promise<void>;
  submitting: boolean;
}

export default function BoardGearModal({
  isOpen,
  onClose,
  onSubmit,
  submitting,
}: BoardGearModalProps) {
  const [form, setForm] = useState({
    type: 'offer' as 'offer' | 'request',
    title: '',
    description: '',
  });

  const handleTypeChange = (type: 'offer' | 'request') => {
    haptics.lightClick();
    setForm(f => ({ ...f, type }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      type: form.type,
      title: form.title,
      description: form.description,
    });
    setForm({ type: 'offer', title: '', description: '' });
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
          <p className="bc-label">Materialbörse</p>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-text">Neuer Eintrag</h2>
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
          {(['offer', 'request'] as const).map(type => (
            <button
              key={type}
              type="button"
              onClick={() => handleTypeChange(type)}
              className={`min-h-11 rounded-lg border px-3 text-micro font-black uppercase tracking-[0.16em] transition-all ${
                form.type === type
                  ? 'border-border bg-surface text-text shadow-sm'
                  : 'border-transparent text-text-dim hover:text-text'
              }`}
            >
              {type === 'offer' ? 'Biete Material' : 'Suche Material'}
            </button>
          ))}
        </div>

        {/* Title */}
        <div>
          <label className="mb-1.5 block text-micro font-black uppercase tracking-[0.18em] text-text-dim">
            Titel
          </label>
          <input
            className="min-h-11 w-full rounded-xl border border-border bg-surface-elevated px-4 text-base font-semibold text-text placeholder:text-text-dim focus:border-accent/50 focus:outline-none"
            placeholder="Titel, z. B. Boxhandschuhe 12oz"
            value={form.title}
            onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
            maxLength={100}
            required
          />
        </div>

        {/* Description */}
        <div>
          <label className="mb-1.5 block text-micro font-black uppercase tracking-[0.18em] text-text-dim">
            Beschreibung
          </label>
          <textarea
            className="w-full resize-none rounded-xl border border-border bg-surface-elevated px-4 py-3 text-base text-text placeholder:text-text-dim focus:border-accent/50 focus:outline-none"
            placeholder="Beschreibung, Zustand, Größe..."
            rows={4}
            value={form.description}
            onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
            maxLength={1000}
            required
          />
        </div>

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
