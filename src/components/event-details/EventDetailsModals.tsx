import React from 'react';
import { Check, Minus, Plus } from 'lucide-react';
import Sheet from '../ui/Sheet';
import Tabs from '../ui/Tabs';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import { Input, Textarea } from '../ui/Field';
import ConfirmModal from '../ConfirmModal';

/**
 * Dialoge der Aktionsverwaltung (Teilnehmer bearbeiten/entfernen,
 * Workflow-Schritt, Packliste). Rein darstellend – der State lebt in
 * EventDetailsAdmin. Seit Broadcast 2.0 als ui/Sheet bzw. ConfirmModal.
 */

interface EditInviteeFormState {
  status: string;
  comment: string;
  guests: number;
}

interface StepFormState {
  name: string;
  message: string;
  scheduled_at: string;
}

interface ChecklistFormState {
  item_name: string;
  notes: string;
  quantity?: number;
}

export interface EventDetailsModalsProps {
  // Edit invitee
  editingInvitee: any | null;
  setEditingInvitee: (inv: any | null) => void;
  editForm: EditInviteeFormState;
  setEditForm: React.Dispatch<React.SetStateAction<EditInviteeFormState>>;
  handleEditInvitee: () => Promise<void>;

  // Delete invitee
  deleteInviteeId: number | null;
  setDeleteInviteeId: (id: number | null) => void;
  handleDeleteInvitee: () => Promise<void>;

  // Step modal
  showStepModal: boolean;
  setShowStepModal: (show: boolean) => void;
  editingStep: any | null;
  setEditingStep: (step: any | null) => void;
  stepForm: StepFormState;
  setStepForm: React.Dispatch<React.SetStateAction<StepFormState>>;
  handleCreateStep: () => Promise<void>;
  handleEditStep: () => Promise<void>;

  // Checklist modal
  showChecklistModal: boolean;
  setShowChecklistModal: (show: boolean) => void;
  checklistForm: ChecklistFormState;
  setChecklistForm: React.Dispatch<React.SetStateAction<ChecklistFormState>>;
  handleCreateChecklistItem: () => Promise<void>;

}

export default function EventDetailsModals({
  editingInvitee,
  setEditingInvitee,
  editForm,
  setEditForm,
  handleEditInvitee,
  deleteInviteeId,
  setDeleteInviteeId,
  handleDeleteInvitee,
  showStepModal,
  setShowStepModal,
  editingStep,
  setEditingStep,
  stepForm,
  setStepForm,
  handleCreateStep,
  handleEditStep,
  showChecklistModal,
  setShowChecklistModal,
  checklistForm,
  setChecklistForm,
  handleCreateChecklistItem,
}: EventDetailsModalsProps) {
  const statusOptions = [
    { id: 'yes', label: 'Dabei' },
    { id: 'maybe', label: 'Vielleicht' },
    { id: 'no', label: 'Absage' },
    { id: 'pending', label: 'Offen' },
  ];
  const closeStep = () => {
    setShowStepModal(false);
    setEditingStep(null);
  };

  return (
    <>
      {/* Teilnehmer bearbeiten */}
      <Sheet
        isOpen={!!editingInvitee}
        onClose={() => setEditingInvitee(null)}
        desktopCenter
        title={editingInvitee ? `${editingInvitee.name_snapshot || editingInvitee.current_name} bearbeiten` : ''}
      >
        <div className="space-y-4 pb-1">
          <div>
            <p className="bc-label bc-label--plain mb-2">Status</p>
            <Tabs
              variant="segmented"
              label="Status"
              items={statusOptions}
              value={editForm.status || 'pending'}
              onChange={(v) => setEditForm((f) => ({ ...f, status: v }))}
            />
          </div>
          <Input
            id="invitee-comment"
            label="Anmerkung"
            value={editForm.comment}
            onChange={(e) => setEditForm((f) => ({ ...f, comment: e.target.value }))}
            placeholder="Kommentar / Notiz"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="bc-label bc-label--plain">Begleitpersonen</span>
            <div className="flex items-center gap-1">
              <IconButton
                icon={Minus}
                label="Eine Begleitperson weniger"
                variant="secondary"
                disabled={editForm.guests === 0}
                onClick={() => setEditForm((f) => ({ ...f, guests: Math.max(0, f.guests - 1) }))}
              />
              <span className="bc-number min-w-10 text-center text-2xl text-text" aria-live="polite">{editForm.guests}</span>
              <IconButton
                icon={Plus}
                label="Eine Begleitperson mehr"
                variant="secondary"
                onClick={() => setEditForm((f) => ({ ...f, guests: f.guests + 1 }))}
              />
            </div>
          </div>
          <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
            <Button variant="secondary" onClick={() => setEditingInvitee(null)}>Abbrechen</Button>
            <Button icon={Check} onClick={handleEditInvitee}>Speichern</Button>
          </div>
        </div>
      </Sheet>

      <ConfirmModal
        isOpen={!!deleteInviteeId}
        title="Teilnehmer entfernen?"
        message="Alle Daten dieses Teilnehmers zu dieser Aktion werden gelöscht."
        confirmLabel="Entfernen"
        onConfirm={handleDeleteInvitee}
        onCancel={() => setDeleteInviteeId(null)}
      />

      {/* Workflow-Schritt anlegen/bearbeiten */}
      <Sheet isOpen={showStepModal} onClose={closeStep} desktopCenter title={editingStep ? 'Schritt bearbeiten' : 'Schritt anlegen'}>
        <div className="space-y-4 pb-1">
          <Input
            id="step-name"
            label="Name"
            value={stepForm.name}
            onChange={(e) => setStepForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="z. B. Erinnerung 1 Woche vorher"
          />
          <Textarea
            id="step-message"
            label="Nachricht"
            rows={3}
            value={stepForm.message}
            onChange={(e) => setStepForm((f) => ({ ...f, message: e.target.value }))}
            placeholder="Inhalt der Benachrichtigung …"
          />
          <Input
            id="step-scheduled"
            label="Planen auf (optional)"
            hint="Ohne Datum wird der Schritt manuell gesendet."
            type="datetime-local"
            value={stepForm.scheduled_at}
            onChange={(e) => setStepForm((f) => ({ ...f, scheduled_at: e.target.value }))}
            className="[color-scheme:dark]"
          />
          <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
            <Button variant="secondary" onClick={closeStep}>Abbrechen</Button>
            <Button icon={Check} onClick={editingStep ? handleEditStep : handleCreateStep}>
              {editingStep ? 'Speichern' : 'Anlegen'}
            </Button>
          </div>
        </div>
      </Sheet>

      {/* Packliste: Eintrag hinzufügen */}
      <Sheet isOpen={showChecklistModal} onClose={() => setShowChecklistModal(false)} desktopCenter title="Mitbringsel hinzufügen">
        <div className="space-y-4 pb-1">
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <Input
              id="checklist-name"
              label="Was wird gebraucht?"
              value={checklistForm.item_name}
              onChange={(e) => setChecklistForm((f) => ({ ...f, item_name: e.target.value }))}
              placeholder="z. B. Gaskocher"
            />
            <Input
              id="checklist-qty"
              label="Menge"
              type="number"
              min={1}
              max={999}
              value={checklistForm.quantity || 1}
              onChange={(e) => setChecklistForm((f) => ({ ...f, quantity: Math.max(1, parseInt(e.target.value) || 1) }))}
            />
          </div>
          <Input
            id="checklist-notes"
            label="Notiz (optional)"
            value={checklistForm.notes}
            onChange={(e) => setChecklistForm((f) => ({ ...f, notes: e.target.value }))}
            placeholder="Details / Bemerkung …"
          />
          <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
            <Button variant="secondary" onClick={() => setShowChecklistModal(false)}>Abbrechen</Button>
            <Button icon={Plus} onClick={handleCreateChecklistItem}>Hinzufügen</Button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
