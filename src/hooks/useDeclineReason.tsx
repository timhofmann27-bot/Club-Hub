import React, { useCallback, useRef, useState } from 'react';
import Sheet from '../components/ui/Sheet';
import Button from '../components/ui/Button';
import { Textarea } from '../components/ui/Field';

/** Muss zur Server-Regel passen (DECLINE_REASON_MIN in api/schemas.ts). */
export const DECLINE_REASON_MIN = 3;
const DECLINE_REASON_MAX = 500;

/**
 * Regel: Mitglieder dürfen nur mit Grund absagen.
 *
 * `askReason()` öffnet ein Sheet mit Pflichtfeld und liefert den Grund —
 * oder `null`, wenn die Person abbricht (dann wird NICHT abgesagt).
 * Die Seite rendert `dialog` einmal irgendwo in ihrem Baum.
 */
export function useDeclineReason() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState<string | undefined>();
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const resolverRef = useRef<((value: string | null) => void) | null>(null);

  const finish = useCallback((value: string | null) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setOpen(false);
    resolve?.(value);
  }, []);

  const askReason = useCallback((eventTitle?: string, initial?: string | null) => {
    // Ein noch offener Dialog gilt als abgebrochen.
    resolverRef.current?.(null);
    setTitle(eventTitle);
    setReason(initial ?? '');
    setTouched(false);
    setOpen(true);
    return new Promise<string | null>((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  const trimmed = reason.trim();
  const valid = trimmed.length >= DECLINE_REASON_MIN;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    finish(trimmed);
  };

  const dialog = (
    <Sheet isOpen={open} onClose={() => finish(null)} desktopCenter title="Absage begründen">
      <form onSubmit={submit} className="space-y-4 pb-1">
        <p className="text-sm text-text-muted">
          {title ? <>Du sagst <strong className="text-text">{title}</strong> ab. </> : null}
          Eine Absage geht nur mit Grund – so kann die Orga besser planen.
        </p>
        <Textarea
          label="Grund"
          rows={3}
          autoFocus
          maxLength={DECLINE_REASON_MAX}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onBlur={() => setTouched(true)}
          placeholder="z. B. Arbeit, krank, Familie …"
          error={touched && !valid ? `Bitte gib einen Grund an (mind. ${DECLINE_REASON_MIN} Zeichen).` : undefined}
        />
        <div className="flex gap-2">
          <Button variant="secondary" block onClick={() => finish(null)}>
            Abbrechen
          </Button>
          <Button type="submit" variant="danger" block disabled={!valid}>
            Absagen
          </Button>
        </div>
      </form>
    </Sheet>
  );

  return { askReason, dialog };
}
