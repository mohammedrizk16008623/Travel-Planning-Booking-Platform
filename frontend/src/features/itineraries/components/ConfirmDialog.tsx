"use client";

import { useEffect, useId, useRef } from "react";

import { ui } from "../ui";

/**
 * Asks before a destructive action (GEN-03), on a cream panel. The native
 * <dialog> traps focus, and Escape cancels.
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  busy = false,
  error,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      className="panel m-auto w-[min(28rem,calc(100%-2rem))] p-0 text-navy backdrop:bg-navy/45"
      aria-labelledby={titleId}
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id={titleId} className={ui.subtitle}>
          {title}
        </h2>
        <p className="text-sm">{message}</p>
        {error && (
          <p role="alert" className={ui.error}>
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <button type="button" className={ui.secondary} onClick={onCancel} disabled={busy}>
            Keep it
          </button>
          <button type="button" className={ui.danger} onClick={onConfirm} disabled={busy}>
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
