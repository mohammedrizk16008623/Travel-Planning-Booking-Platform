"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { ui } from "./ui";

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="panel m-auto w-[calc(100%-2rem)] max-w-lg p-6 text-navy backdrop:bg-navy/50"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <h2 id={titleId} className={ui.subtitle}>{title}</h2>
      <div className="my-4 space-y-3 text-sm leading-6">{children}</div>
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" autoFocus className={ui.secondary} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={ui.danger} disabled={busy} onClick={onConfirm}>
          {busy ? "Applying…" : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}