import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Ban, BellRing, Check, Plus, RotateCcw, Trash2, UserPlus, Wallet } from 'lucide-react';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import Sticker from '../ui/Sticker';
import Sheet from '../ui/Sheet';
import EmptyState from '../ui/EmptyState';
import ActionMenu from '../ui/ActionMenu';
import ConfirmModal from '../ConfirmModal';
import MemberMultiSelect, { type SelectableMember } from '../MemberMultiSelect';
import { Input } from '../ui/Field';
import { formatEuro, parseEuroInput } from '../../lib/merchPricing';
import { cn } from '../../lib/utils';
import type { Due, DueStatus } from '../../types';
import { api, formatDay, jsonInit } from './shared';

const STATUS_LABEL: Record<DueStatus, string> = { open: 'Offen', paid: 'Bezahlt', waived: 'Erlassen' };
const STATUS_TONE: Record<DueStatus, 'warning' | 'success' | 'neutral'> = { open: 'warning', paid: 'success', waived: 'neutral' };

/** SQLite-Zeitstempel (UTC) auf den heutigen Kalendertag prüfen. */
function remindedToday(value: string | null): boolean {
  if (!value) return false;
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function openSummary(due: Due) {
  const open = due.people.filter((p) => p.status === 'open');
  return { count: open.length, cents: open.length * due.amount_cents };
}

/**
 * Reiter „Beiträge“ (Admins und Rollen mit Kassenrecht): Beiträge anlegen,
 * Zahlungsstand je Mitglied pflegen, erinnern (höchstens einmal pro Tag),
 * weitere Mitglieder hinzufügen oder den Beitrag löschen.
 */
export default function DuesTab() {
  const [dues, setDues] = useState<Due[] | null>(null);
  const [people, setPeople] = useState<SelectableMember[]>([]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: '', amount: '', dueDate: '', personIds: [] as number[] });
  const [saving, setSaving] = useState(false);
  const [addingTo, setAddingTo] = useState<Due | null>(null);
  const [addIds, setAddIds] = useState<number[]>([]);
  const [adding, setAdding] = useState(false);
  const [toDelete, setToDelete] = useState<Due | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [remindingId, setRemindingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const [d, p] = await Promise.all([
        api<Due[]>('/api/admin/dues'),
        api<SelectableMember[]>('/api/admin/finance-people').catch(() => []),
      ]);
      setDues(Array.isArray(d) ? d : []);
      setPeople(Array.isArray(p) ? p : []);
    } catch (e: any) {
      toast.error(e?.message || 'Beiträge konnten nicht geladen werden');
      setDues([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const amountCents = parseEuroInput(form.amount, 1_000_000);
  const amountError =
    form.amount.trim() === ''
      ? undefined
      : amountCents === null
        ? 'Bitte einen Betrag wie 25 oder 12,50 eingeben (max. 10.000 €)'
        : amountCents === 0
          ? 'Betrag muss größer als 0 € sein'
          : undefined;

  const openCreate = () => {
    setForm({ title: '', amount: '', dueDate: '', personIds: [] });
    setCreating(true);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.title.trim().length < 3 || !amountCents || form.personIds.length === 0) return;
    setSaving(true);
    try {
      await api(
        '/api/admin/dues',
        jsonInit('POST', {
          title: form.title.trim(),
          amount_cents: amountCents,
          due_date: form.dueDate || null,
          person_ids: form.personIds,
        }),
      );
      toast.success('Beitrag angelegt');
      setCreating(false);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (due: Due, personId: number, status: DueStatus) => {
    setBusyKey(`${due.id}:${personId}`);
    try {
      await api(`/api/admin/dues/${due.id}/persons/${personId}`, jsonInit('PATCH', { status }));
      toast.success(status === 'paid' ? 'Als bezahlt markiert' : status === 'waived' ? 'Erlassen' : 'Wieder offen');
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setBusyKey(null);
    }
  };

  const remind = async (due: Due) => {
    setRemindingId(due.id);
    try {
      const r = await api<{ reminded: number }>(`/api/admin/dues/${due.id}/remind`, { method: 'POST' });
      toast.success(r.reminded === 1 ? '1 Person erinnert' : `${r.reminded} Personen erinnert`);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setRemindingId(null);
    }
  };

  const openAdd = (due: Due) => {
    setAddIds([]);
    setAddingTo(due);
  };

  const addPeople = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addingTo || addIds.length === 0) return;
    setAdding(true);
    try {
      const r = await api<{ added: number }>(`/api/admin/dues/${addingTo.id}/persons`, jsonInit('POST', { person_ids: addIds }));
      toast.success(r.added === 1 ? '1 Mitglied hinzugefügt' : `${r.added} Mitglieder hinzugefügt`);
      setAddingTo(null);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setAdding(false);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await api(`/api/admin/dues/${toDelete.id}`, { method: 'DELETE' });
      toast.success('Beitrag gelöscht');
      setToDelete(null);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const addCandidates = addingTo
    ? people.filter((p) => !addingTo.people.some((x) => x.person_id === p.id))
    : [];

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold text-text">Beiträge</h2>
        <Button size="sm" icon={Plus} onClick={openCreate}>
          Beitrag
        </Button>
      </div>

      {dues === null ? (
        <p className="text-sm text-text-dim">Wird geladen …</p>
      ) : dues.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="Noch keine Beiträge"
          hint="Lege zum Beispiel den Jahresbeitrag oder die Fahrtkasse an und wähle, wer zahlen soll. Jede Person wird benachrichtigt."
          action={
            <Button icon={Plus} onClick={openCreate}>
              Beitrag anlegen
            </Button>
          }
        />
      ) : (
        <ul className="space-y-3">
          {dues.map((due) => {
            const open = openSummary(due);
            const done = open.count === 0;
            const sentToday = remindedToday(due.reminded_at);
            return (
              <li key={due.id}>
                <Panel bar={done ? 'success' : 'warning'}>
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-display text-[1.0625rem] font-bold leading-snug text-text">{due.title}</h3>
                      <p className="mt-1 text-sm text-text-muted">
                        <strong className="font-semibold tabular-nums text-text">{formatEuro(due.amount_cents)}</strong>
                        {due.due_date ? ` · fällig am ${formatDay(due.due_date)}` : ''}
                        {' · '}
                        {open.count === 0
                          ? 'alle erledigt'
                          : `${open.count} von ${due.people.length} offen (${formatEuro(open.cents)})`}
                      </p>
                    </div>
                    <IconButton
                      icon={Trash2}
                      label={`Beitrag „${due.title}“ löschen`}
                      variant="danger"
                      onClick={() => setToDelete(due)}
                    />
                  </div>

                  <ul className="mt-3 divide-y divide-border border-t border-border">
                    {due.people.map((p) => (
                      <li key={p.person_id} className="flex min-h-12 items-center gap-2 py-1.5">
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text">{p.name}</span>
                        <Sticker tone={STATUS_TONE[p.status]}>{STATUS_LABEL[p.status]}</Sticker>
                        <ActionMenu
                          triggerLabel={`Zahlungsstand für ${p.name} ändern`}
                          items={[
                            {
                              label: 'Offen',
                              icon: RotateCcw,
                              disabled: p.status === 'open',
                              onClick: () => void setStatus(due, p.person_id, 'open'),
                            },
                            {
                              label: 'Bezahlt',
                              icon: Check,
                              disabled: p.status === 'paid',
                              onClick: () => void setStatus(due, p.person_id, 'paid'),
                            },
                            {
                              label: 'Erlassen',
                              icon: Ban,
                              disabled: p.status === 'waived',
                              onClick: () => void setStatus(due, p.person_id, 'waived'),
                            },
                          ]}
                        />
                        {busyKey === `${due.id}:${p.person_id}` && (
                          <span className="sr-only" role="status">Wird gespeichert …</span>
                        )}
                      </li>
                    ))}
                  </ul>

                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                    <Button
                      variant="outline"
                      size="sm"
                      icon={BellRing}
                      loading={remindingId === due.id}
                      disabled={done || sentToday}
                      onClick={() => void remind(due)}
                    >
                      {sentToday ? 'Heute erinnert' : 'Erinnern'}
                    </Button>
                    <Button variant="secondary" size="sm" icon={UserPlus} onClick={() => openAdd(due)}>
                      Mitglieder
                    </Button>
                  </div>
                </Panel>
              </li>
            );
          })}
        </ul>
      )}

      <Sheet isOpen={creating} onClose={() => !saving && setCreating(false)} lockClose={saving} desktopCenter title="Beitrag anlegen">
        <form onSubmit={create} className="space-y-4 pb-1">
          <Input
            id="due-title"
            label="Titel"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="z. B. Jahresbeitrag 2026"
            minLength={3}
            maxLength={80}
            required
          />
          <Input
            id="due-amount"
            label="Betrag in Euro"
            inputMode="decimal"
            autoComplete="off"
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
            placeholder="z. B. 25 oder 12,50"
            maxLength={9}
            required
            error={amountError}
          />
          <Input
            id="due-date"
            label="Fällig am (optional)"
            type="date"
            value={form.dueDate}
            onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
          />
          <MemberMultiSelect members={people} selectedIds={form.personIds} onChange={(ids) => setForm({ ...form, personIds: ids })} />
          <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
            <Button variant="secondary" onClick={() => setCreating(false)} disabled={saving}>
              Abbrechen
            </Button>
            <Button
              type="submit"
              icon={Check}
              loading={saving}
              disabled={form.title.trim().length < 3 || !amountCents || form.personIds.length === 0}
            >
              Anlegen
            </Button>
          </div>
        </form>
      </Sheet>

      <Sheet
        isOpen={addingTo !== null}
        onClose={() => !adding && setAddingTo(null)}
        lockClose={adding}
        desktopCenter
        title="Mitglieder hinzufügen"
      >
        <form onSubmit={addPeople} className="space-y-4 pb-1">
          <p className="text-sm text-text-muted">
            Für „{addingTo?.title}“ ({addingTo ? formatEuro(addingTo.amount_cents) : ''}) weitere Mitglieder hinzufügen. Sie werden benachrichtigt.
          </p>
          {addCandidates.length === 0 ? (
            <p className="rounded-md border border-border bg-surface-muted p-3 text-sm text-text-dim">
              Alle Mitglieder sind bereits eingetragen.
            </p>
          ) : (
            <MemberMultiSelect members={addCandidates} selectedIds={addIds} onChange={setAddIds} />
          )}
          <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
            <Button variant="secondary" onClick={() => setAddingTo(null)} disabled={adding}>
              Abbrechen
            </Button>
            <Button type="submit" icon={UserPlus} loading={adding} disabled={addCandidates.length === 0 || addIds.length === 0}>
              Hinzufügen
            </Button>
          </div>
        </form>
      </Sheet>

      <ConfirmModal
        isOpen={toDelete !== null}
        title="Beitrag löschen?"
        message={`„${toDelete?.title ?? ''}“ wird mit allen Zahlungsständen gelöscht. Das lässt sich nicht rückgängig machen.`}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setToDelete(null)}
        pending={deleting}
      />
    </div>
  );
}
