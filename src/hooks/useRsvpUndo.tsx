import { useCallback } from 'react';
import toast from 'react-hot-toast';

/**
 * RSVP-Undo als gemeinsamer Baustein: Nach dem Speichern einer Antwort
 * erscheint ein 5s-Toast mit „Rückgängig". Die Antwort kann zurückgenommen
 * werden, der vorherige Status wird wiederhergestellt.
 *
 * Vorher lagen identische Implementierungen in PersonDashboard und
 * EventDetailsMember — genau die Art Duplikat, die bei Schema-Änderungen
 * an zwei Stellen gepatcht werden muss. Hier ist die einzige Quelle.
 */
export function useRsvpUndo() {
  const showUndoToast = useCallback(
    (opts: {
      token: string;
      label: string;
      /** Status, der beim Undo wiederhergestellt wird (null → pending). */
      previousStatus: string | null;
      /** Route, über die die Antwort zurückgenommen wird. */
      respondUrl?: (token: string) => string;
      /**
       * Grund der vorherigen Absage. Eine Absage geht nur mit Grund — fehlt er
       * (Client kennt ihn nicht), wird statt „Absage" auf „offen" zurückgesetzt.
       */
      previousComment?: string | null;
      /** Wird nach erfolgreichem Undo aufgerufen, mit dem tatsächlich wiederhergestellten Status. */
      onUndone?: (restoredStatus: string) => void;
      /** Wird aufgerufen, wenn der Undo fehlschlägt. */
      onUndoFailed?: () => void;
    }) => {
      const { token, label, previousStatus, previousComment, respondUrl, onUndone, onUndoFailed } = opts;
      const wanted = previousStatus || 'pending';
      const revertTo = wanted === 'no' && !previousComment?.trim() ? 'pending' : wanted;
      const url = respondUrl ? respondUrl(token) : `/api/public/respond/${token}`;

      const undo = async () => {
        try {
          const undoRes = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(revertTo === 'no' ? { status: revertTo, comment: previousComment } : { status: revertTo }),
          });
          if (!undoRes.ok) throw new Error('Undo fehlgeschlagen');
          toast.success(revertTo !== wanted ? 'Antwort zurückgenommen – Status jetzt offen' : 'Antwort zurückgenommen');
          onUndone?.(revertTo);
        } catch {
          toast.error('Undo fehlgeschlagen');
          onUndoFailed?.();
        }
      };

      toast(
        (t) => (
          <div className="flex items-center gap-3">
            <span>{label}</span>
            <button
              onClick={() => {
                toast.dismiss(t.id);
                undo();
              }}
              className="min-h-11 rounded-md border border-accent/40 bg-accent/12 px-3 font-display text-xs font-bold uppercase tracking-[0.06em] text-accent transition-colors hover:bg-accent/20 active:scale-95"
            >
              Rückgängig
            </button>
          </div>
        ),
        { duration: 5000, id: `undo-${token}` }
      );
    },
    []
  );

  return { showUndoToast };
}
