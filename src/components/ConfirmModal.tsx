import React from 'react';
import { AlertTriangle, HelpCircle, X, Loader2 } from 'lucide-react';
import Sheet from './ui/Sheet';

interface Props {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  confirmLabel?: string;
  cancelLabel?: string;
  pending?: boolean;
  /** danger (Standard) für Löschen; accent für nicht-destruktive Bestätigungen */
  tone?: 'danger' | 'accent';
}

export default function ConfirmModal({ isOpen, title, message, onConfirm, onCancel, confirmLabel = "Löschen", cancelLabel = "Abbrechen", pending = false, tone = "danger" }: Props) {
  const isDanger = tone === "danger";
  const Icon = isDanger ? AlertTriangle : HelpCircle;
  return (
    <Sheet
      isOpen={isOpen}
      onClose={onCancel}
      position="center"
      lockClose={pending}
      panelClassName="bg-surface-muted p-6 sm:p-8"
    >
      <button
        type="button"
        onClick={onCancel}
        disabled={pending}
        aria-label="Dialog schließen"
        className="absolute right-4 top-4 z-10 flex h-11 w-11 items-center justify-center rounded-md text-text-dim transition-all hover:bg-surface-elevated hover:text-text active:scale-95 disabled:cursor-not-allowed disabled:opacity-30"
      >
        <X className="w-6 h-6" />
      </button>

      <div className="relative z-10 mb-6 flex items-center gap-4 pr-10">
        <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-md border ${isDanger ? "border-danger/20 bg-danger/10" : "border-accent/30 bg-accent-muted"}`}>
          <Icon className={`h-6 w-6 ${isDanger ? "text-danger" : "text-accent"}`} aria-hidden="true" />
        </div>
        <h3 className="font-display text-xl font-bold leading-tight text-text">{title}</h3>
      </div>

      <p className="mb-6 text-[0.9375rem] leading-relaxed text-text-muted">{message}</p>

      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={onConfirm}
          disabled={pending}
          className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-md px-6 font-display text-sm font-bold uppercase tracking-[0.06em] transition-[filter,transform] ${isDanger ? "bg-danger text-on-danger" : "bg-accent text-accent-foreground"} hover:brightness-110 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50`}
        >
          {pending && <Loader2 className="w-4 h-4 animate-spin" />}
          {confirmLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className="min-h-12 w-full rounded-md border border-border-strong bg-surface-elevated px-6 font-display text-sm font-bold uppercase tracking-[0.06em] text-text transition-colors hover:bg-surface active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-30"
        >
          {cancelLabel}
        </button>
      </div>
    </Sheet>
  );
}
