import Sheet from '../ui/Sheet';
import Button from '../ui/Button';
import { Input, Select, Textarea } from '../ui/Field';
import React, { useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import toast from 'react-hot-toast';
import { haptics } from '../../lib/haptics';

interface SuggestEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (xpAward: number) => void;
}

export default function SuggestEventModal({ isOpen, onClose, onSuccess }: SuggestEventModalProps) {
  const [form, setForm] = useState({
    title: '',
    description: '',
    proposed_date: '',
    location: '',
    type: 'event',
  });
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error('Ein Titel wird benötigt');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/public/events/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Fehler beim Senden des Vorschlags');
      }
      haptics.success();
      toast.success('Vorschlag gesendet.');
      setForm({ title: '', description: '', proposed_date: '', location: '', type: 'event' });
      onSuccess(10);
      onClose();
    } catch (err: any) {
      haptics.error();
      toast.error(err.message || 'Fehler beim Senden des Vorschlags');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet isOpen={isOpen} onClose={onClose} desktopCenter lockClose={submitting} title="Aktion vorschlagen">
      <form onSubmit={handleSubmit} className="space-y-4 pb-1">
        <p className="text-sm text-text-muted">
          Deine Idee landet bei der Orga. Für jeden Vorschlag gibt es +10 XP.
        </p>
        <Input
          label="Titel der Aktion *"
          required
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
          placeholder="z. B. Kanutour oder Zeltlager"
        />
        <Textarea
          label="Beschreibung"
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          placeholder="Was genau hast du vor?"
          rows={3}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Datum (optional)"
            type="datetime-local"
            value={form.proposed_date}
            onChange={(e) => setForm({ ...form, proposed_date: e.target.value })}
          />
          <Select label="Typ" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            <option value="event">Aktion</option>
            <option value="wanderung">Wanderung</option>
            <option value="sport">Sport & Bewegung</option>
            <option value="demo">Demo / Versammlung</option>
            <option value="spontan">Spontanes Treffen</option>
          </Select>
        </div>
        <Input
          label="Vorgeschlagener Ort"
          value={form.location}
          onChange={(e) => setForm({ ...form, location: e.target.value })}
          placeholder="z. B. Naturpark oder Vereinsheim"
        />
        <Button type="submit" block loading={submitting} icon={CalendarPlus}>
          Idee einreichen
        </Button>
      </form>
    </Sheet>
  );
}
