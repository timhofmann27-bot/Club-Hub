import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Gavel, ListChecks, Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import Sticker from '../ui/Sticker';
import Sheet from '../ui/Sheet';
import Tabs from '../ui/Tabs';
import EmptyState from '../ui/EmptyState';
import Toggle from '../ui/Toggle';
import ConfirmModal from '../ConfirmModal';
import MemberMultiSelect, { type SelectableMember } from '../MemberMultiSelect';
import { Input, Select, Textarea } from '../ui/Field';
import { useAuth, useIsAdmin } from '../../contexts/AuthContext';
import { penaltyKind } from '../../lib/penaltyCatalog.ts';
import { centsToInput, parseEuroInput } from '../../lib/merchPricing';
import PenaltyDetail from '../PenaltyDetail';
import { cn } from '../../lib/utils';
import type { PenaltyCatalogEntry } from '../../types';
import { api, jsonInit } from './shared';

interface FormState {
  title: string;
  description: string;
  kind: PenaltyFormKind;
  in_kind_penalty: string;
  /** Euro-Eingabe als Text („10,50“) */
  amount: string;
  is_active: boolean;
}

type PenaltyFormKind = 'in_kind' | 'money';

const EMPTY_FORM: FormState = { title: '', description: '', kind: 'in_kind', in_kind_penalty: '', amount: '', is_active: true };

/** Katalogeintrag → Formular (Sachstrafe oder Geldbetrag). */
function formFromEntry(entry: PenaltyCatalogEntry, isActive = entry.is_active === 1): FormState {
  const money = penaltyKind(entry) === 'money';
  return {
    title: entry.title,
    description: entry.description ?? '',
    kind: money ? 'money' : 'in_kind',
    in_kind_penalty: entry.in_kind_penalty ?? '',
    amount: money ? centsToInput(entry.amount_cents as number) : '',
    is_active: isActive,
  };
}

/** Euro-Feld: leer = ok (keine Strafe), sonst > 0 und gültig. */
function amountError(f: FormState): string | null {
  if (f.kind !== 'money' || f.amount.trim() === '') return null;
  const cents = parseEuroInput(f.amount);
  if (cents === null) return 'Bitte einen Betrag wie 10 oder 5,50 eingeben (max. 1.000 €)';
  if (cents === 0) return 'Betrag muss größer als 0 € sein';
  return null;
}

/** Drei typische Regeln als Startpunkt; Beträge lassen sich danach anpassen. */
const TEMPLATE_ENTRIES = [
  { title: 'Zu spät gekommen', description: 'Mehr als 10 Minuten nach Treffpunkt.', amount_cents: 500 },
  { title: 'Nicht abgesagt', description: 'Ohne Absage nicht erschienen.', amount_cents: 1000 },
  { title: 'Keine Präsentationskleidung', description: 'Ohne Teamkleidung zum Spiel oder Auftritt.', amount_cents: 500 },
];

/**
 * Reiter „Regeln“: Strafenkatalog. Admins pflegen ihn, Admins und Rollen mit
 * Kassenrecht vergeben daraus Strafen; Mitglieder sehen ihn nur lesend.
 */
export function PenaltyCatalogRules({ onAwarded }: { onAwarded: () => void }) {
  const { isAdmin, canFinance } = useAuth();
  const [entries, setEntries] = useState<PenaltyCatalogEntry[] | null>(null);
  const [editing, setEditing] = useState<PenaltyCatalogEntry | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [templating, setTemplating] = useState(false);
  const [toDelete, setToDelete] = useState<PenaltyCatalogEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [awarding, setAwarding] = useState<PenaltyCatalogEntry | null>(null);

  const load = useCallback(async () => {
    try {
      const url = isAdmin ? '/api/admin/penalty-catalog' : '/api/public/penalty-catalog';
      setEntries(await api<PenaltyCatalogEntry[]>(url));
    } catch (e: any) {
      toast.error(e?.message || 'Strafenkatalog konnte nicht geladen werden');
      setEntries([]);
    }
  }, [isAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  const openNew = () => {
    setForm(EMPTY_FORM);
    setEditing('new');
  };

  const openEdit = (entry: PenaltyCatalogEntry) => {
    setForm(formFromEntry(entry));
    setEditing(entry);
  };

  const closeForm = () => {
    if (!saving) setEditing(null);
  };

  const payloadFor = (f: FormState, entry?: PenaltyCatalogEntry) => ({
    title: f.title.trim(),
    description: f.description.trim() || null,
    // Nur die gewählte Art wird gespeichert, die andere geleert.
    in_kind_penalty: f.kind === 'in_kind' ? f.in_kind_penalty.trim() || null : null,
    amount_cents: f.kind === 'money' && f.amount.trim() ? parseEuroInput(f.amount) : null,
    is_active: f.is_active,
    sort_order: entry?.sort_order ?? 0,
  });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      if (editing === 'new') {
        await api('/api/admin/penalty-catalog', jsonInit('POST', payloadFor(form)));
        toast.success('Eintrag angelegt');
      } else {
        await api(`/api/admin/penalty-catalog/${editing.id}`, jsonInit('PUT', payloadFor(form, editing)));
        toast.success('Eintrag gespeichert');
      }
      setEditing(null);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (entry: PenaltyCatalogEntry, active: boolean) => {
    const f = formFromEntry(entry, active);
    try {
      await api(`/api/admin/penalty-catalog/${entry.id}`, jsonInit('PUT', payloadFor(f, entry)));
      setEntries((prev) => prev?.map((x) => (x.id === entry.id ? { ...x, is_active: active ? 1 : 0 } : x)) ?? null);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await api(`/api/admin/penalty-catalog/${toDelete.id}`, { method: 'DELETE' });
      toast.success('Eintrag gelöscht');
      setToDelete(null);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const createTemplate = async () => {
    setTemplating(true);
    try {
      for (const entry of TEMPLATE_ENTRIES) {
        await api('/api/admin/penalty-catalog', jsonInit('POST', {
          title: entry.title,
          description: entry.description,
          in_kind_penalty: null,
          amount_cents: entry.amount_cents,
          is_active: true,
          sort_order: 0,
        }));
      }
      toast.success('Vorlage angelegt – Beträge kannst du anpassen');
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Vorlage konnte nicht angelegt werden');
      await load();
    } finally {
      setTemplating(false);
    }
  };

  if (entries === null) return <p className="text-sm text-text-dim">Wird geladen …</p>;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold text-text">Strafenkatalog</h2>
        {isAdmin && entries.length > 0 && (
          <Button size="sm" icon={Plus} onClick={openNew}>
            Eintrag
          </Button>
        )}
      </div>

      {entries.length === 0 ? (
        <EmptyState
          icon={Gavel}
          title="Noch keine Einträge"
          hint={
            isAdmin
              ? 'Lege den ersten Verstoß mit seiner Strafe an – Sachstrafe oder Geldbetrag. Oder starte mit drei typischen Regeln und passe die Beträge an.'
              : 'Die Verwaltung hat noch keinen Strafenkatalog hinterlegt.'
          }
          action={
            isAdmin ? (
              <div className="flex flex-col gap-2">
                <Button icon={Plus} onClick={openNew}>
                  Eintrag anlegen
                </Button>
                <Button variant="secondary" icon={ListChecks} loading={templating} onClick={() => void createTemplate()}>
                  Vorlage verwenden
                </Button>
              </div>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-3">
          {entries.map((entry) => {
            const inactive = entry.is_active !== 1;
            return (
              <li key={entry.id}>
                <Panel bar={inactive ? false : 'danger'} className={cn(inactive && 'opacity-60')}>
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-[1.0625rem] font-bold leading-snug text-text">{entry.title}</h3>
                        {inactive && <Sticker tone="neutral">Inaktiv</Sticker>}
                      </div>
                      {entry.description && (
                        <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-text-muted">{entry.description}</p>
                      )}
                      <PenaltyDetail entry={entry} className="mt-2" />
                    </div>
                    {isAdmin && (
                      <div className="flex shrink-0 items-center gap-1">
                        <IconButton icon={Pencil} label={`„${entry.title}“ bearbeiten`} onClick={() => openEdit(entry)} />
                        <IconButton icon={Trash2} label={`„${entry.title}“ löschen`} onClick={() => setToDelete(entry)} />
                      </div>
                    )}
                  </div>
                  {(isAdmin || (canFinance && !inactive)) && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                      {isAdmin ? (
                        <Toggle checked={!inactive} onChange={(v) => void toggleActive(entry, v)} label="Sichtbar" />
                      ) : (
                        <span />
                      )}
                      {canFinance && !inactive && (
                        <Button variant="outline" size="sm" icon={UserPlus} onClick={() => setAwarding(entry)}>
                          Vergeben
                        </Button>
                      )}
                    </div>
                  )}
                </Panel>
              </li>
            );
          })}
        </ul>
      )}

      {isAdmin && (
        <Sheet
          isOpen={editing !== null}
          onClose={closeForm}
          lockClose={saving}
          desktopCenter
          title={editing === 'new' ? 'Neuer Eintrag' : 'Eintrag bearbeiten'}
        >
          <form onSubmit={save} className="space-y-4">
            <Input
              id="penalty-title"
              label="Verstoß"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="z. B. Unentschuldigt gefehlt"
              minLength={3}
              maxLength={80}
              required
            />
            <Textarea
              id="penalty-description"
              label="Beschreibung (optional)"
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Wann gilt dieser Eintrag?"
              maxLength={500}
            />
            <div className="space-y-2">
              <span className="bc-label" id="penalty-kind-label">Art der Strafe</span>
              <Tabs
                variant="segmented"
                items={[
                  { id: 'in_kind', label: 'Sachstrafe' },
                  { id: 'money', label: 'Geldbetrag' },
                ]}
                value={form.kind}
                onChange={(id) => setForm({ ...form, kind: id as PenaltyFormKind })}
                label="Art der Strafe"
                idPrefix="penalty-kind"
                fill
              />
            </div>
            {form.kind === 'in_kind' ? (
              <Input
                id="penalty-in-kind"
                label="Sachstrafe (optional)"
                value={form.in_kind_penalty}
                onChange={(e) => setForm({ ...form, in_kind_penalty: e.target.value })}
                placeholder="z. B. Kuchen zum nächsten Treffen"
                maxLength={200}
              />
            ) : (
              <Input
                id="penalty-amount"
                label="Betrag in Euro"
                inputMode="decimal"
                autoComplete="off"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                placeholder="z. B. 10 oder 5,50"
                maxLength={9}
                error={amountError(form) ?? undefined}
              />
            )}
            <Toggle
              checked={form.is_active}
              onChange={(v) => setForm({ ...form, is_active: v })}
              label="Sichtbar"
              description="Sichtbare Einträge sehen alle Mitglieder; nur sie lassen sich vergeben."
            />
            <div className="flex gap-2 pt-1">
              <Button variant="ghost" block onClick={closeForm} disabled={saving}>
                Abbrechen
              </Button>
              <Button type="submit" block loading={saving} disabled={form.title.trim().length < 3 || amountError(form) !== null}>
                Speichern
              </Button>
            </div>
          </form>
        </Sheet>
      )}

      {canFinance && awarding && (
        <AwardSheet
          entry={awarding}
          onClose={() => setAwarding(null)}
          onDone={() => {
            setAwarding(null);
            onAwarded();
          }}
        />
      )}

      <ConfirmModal
        isOpen={toDelete !== null}
        title="Eintrag löschen?"
        message={`„${toDelete?.title ?? ''}“ wird aus dem Katalog entfernt. Bereits vergebene Strafen bleiben unverändert.`}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setToDelete(null)}
        pending={deleting}
      />
    </div>
  );
}

/** Sheet „Strafe vergeben“: Mitglieder wählen, optional Aktion + Notiz. */
function AwardSheet({ entry, onClose, onDone }: { entry: PenaltyCatalogEntry; onClose: () => void; onDone: () => void }) {
  const isAdmin = useIsAdmin();
  const [members, setMembers] = useState<SelectableMember[] | null>(null);
  const [events, setEvents] = useState<{ id: number; title: string }[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [eventId, setEventId] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api<SelectableMember[]>('/api/admin/finance-people').catch(() => []),
      isAdmin ? api<{ id: number; title: string }[]>('/api/admin/events').catch(() => []) : Promise.resolve([]),
    ]).then(([m, e]) => {
      if (!alive) return;
      setMembers(Array.isArray(m) ? m : []);
      setEvents(Array.isArray(e) ? e : []);
    });
    return () => {
      alive = false;
    };
  }, [isAdmin]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setSubmitting(true);
    try {
      const r = await api<{ created: number }>(
        '/api/admin/penalties',
        jsonInit('POST', {
          catalog_id: entry.id,
          person_ids: selectedIds,
          event_id: eventId ? Number(eventId) : null,
          note: note.trim() || null,
        }),
      );
      toast.success(r.created === 1 ? 'Strafe vergeben' : `${r.created} Strafen vergeben`);
      onDone();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet isOpen onClose={onClose} lockClose={submitting} desktopCenter title="Strafe vergeben">
      <form onSubmit={submit} className="space-y-4 pb-1">
        <Panel tone="danger" padding="sm">
          <p className="font-display font-bold text-text">{entry.title}</p>
          <PenaltyDetail entry={entry} className="mt-1" />
        </Panel>

        {members === null ? (
          <p className="text-sm text-text-dim">Mitglieder werden geladen …</p>
        ) : (
          <MemberMultiSelect members={members} selectedIds={selectedIds} onChange={setSelectedIds} />
        )}

        {events.length > 0 && (
          <Select id="award-event" label="Aktion (optional)" value={eventId} onChange={(e) => setEventId(e.target.value)}>
            <option value="">Keine Aktion</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title}
              </option>
            ))}
          </Select>
        )}
        <Textarea
          id="award-note"
          label="Notiz (optional)"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="z. B. 30 Minuten zu spät"
          maxLength={300}
        />

        <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Abbrechen
          </Button>
          <Button type="submit" variant="danger" icon={Gavel} loading={submitting} disabled={selectedIds.length === 0}>
            {selectedIds.length || 'Keine'} vergeben
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
