"use client";

import { useEffect, useId, useRef } from "react";

import { ui } from "../ui";

/**
 * Asks before a destructive action (GEN-03). Uses the native <dialog>, so
 * focus is trapped and Escape cancels.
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
      className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-lg p-0 shadow-xl backdrop:bg-black/40"
      aria-labelledby={titleId}
    >
      <div className="flex flex-col gap-4 bg-white p-5 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100">
        <h2 id={titleId} className={ui.h2}>
          {title}
        </h2>
        <p className="text-sm">{message}</p>
        {error && (
          <p role="alert" className={ui.alertError}>
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className={ui.buttonSecondary}
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className={ui.buttonDanger}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
