import { useState } from 'react';
import { Check, ListChecks, Search, Square } from 'lucide-react';
import Button from './ui/Button';
import { Input } from './ui/Field';
import { cn } from '../lib/utils';

export interface SelectableMember {
  id: number;
  name: string;
  username?: string | null;
}

/**
 * Mehrfachauswahl von Mitgliedern (Suche + „Alle/Keine“ für die gefilterte
 * Liste). Ursprünglich aus dem Strike-Verteilen-Dialog, jetzt fürs Vergeben
 * von Strafen aus dem Strafenkatalog.
 */
export default function MemberMultiSelect({
  members,
  selectedIds,
  onChange,
}: {
  members: SelectableMember[];
  selectedIds: number[];
  onChange: (ids: number[]) => void;
}) {
  const [search, setSearch] = useState('');

  const query = search.trim().toLowerCase();
  const filtered = members.filter(
    (m) => !query || m.name.toLowerCase().includes(query) || (m.username || '').toLowerCase().includes(query),
  );
  const visibleIds = filtered.map((m) => m.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

  const toggle = (id: number) =>
    onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);

  const toggleVisible = () =>
    onChange(
      allVisibleSelected
        ? selectedIds.filter((id) => !visibleIds.includes(id))
        : [...new Set([...selectedIds, ...visibleIds])],
    );

  return (
    <div className="space-y-2">
      <div className="flex items-end gap-2">
        <Input
          aria-label="Mitglieder suchen"
          icon={Search}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Mitglieder suchen …"
          wrapperClassName="min-w-0 flex-1"
        />
        <Button
          variant="secondary"
          icon={allVisibleSelected ? Square : ListChecks}
          onClick={toggleVisible}
          disabled={filtered.length === 0}
        >
          {allVisibleSelected ? 'Keine' : 'Alle'}
        </Button>
      </div>
      <p className="text-xs text-text-dim">
        {selectedIds.length} von {members.length} ausgewählt
      </p>
      <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-md border border-border">
        {filtered.length === 0 ? (
          <li className="px-3 py-8 text-center text-sm text-text-dim">Keine Mitglieder gefunden.</li>
        ) : (
          filtered.map((member) => {
            const selected = selectedIds.includes(member.id);
            return (
              <li key={member.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggle(member.id)}
                  className={cn(
                    'flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left transition-colors',
                    selected ? 'bg-accent/[0.08]' : 'hover:bg-surface-elevated',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded-xs border',
                      selected ? 'border-accent bg-accent text-accent-foreground' : 'border-border-strong text-transparent',
                    )}
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text">{member.name}</span>
                </button>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
