"use client";

import { useEffect, useId, useRef } from "react";

import { ui } from "./ui";

/**
 * Asks before a destructive action (GEN-03), on a cream panel in the
 * Contrail look. The native <dialog> traps focus, and Escape cancels.
 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  busy = false,
  error,
  onConfirm,
  onCancel,
}: {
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

  // Rendered only while it should be open, so open it on mount.
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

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
        <h2 id={titleId} className={ui.subtitle}>{title}</h2>
        <p className="text-sm">{message}</p>
        {error && <p role="alert" className={ui.error}>{error}</p>}
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" className={ui.secondary} onClick={onCancel} disabled={busy}>Keep it</button>
          <button type="button" className={ui.danger} onClick={onConfirm} disabled={busy}>{busy ? "Working…" : confirmLabel}</button>
        </div>
      </div>
    </dialog>
  );
}
