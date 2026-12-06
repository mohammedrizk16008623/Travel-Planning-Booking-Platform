"use client";

import { useEffect, useRef } from "react";
import { ui } from "@/features/platform/ui";

export function ConfirmDialog({ title, children, confirmLabel, busy, onConfirm, onCancel }: {
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog ref={dialog} aria-labelledby="admin-confirm-title" onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }} className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50">
    <h2 id="admin-confirm-title" className={ui.subtitle}>{title}</h2>
    <div className="my-4 space-y-3 text-sm leading-6">{children}</div>
    <div className="flex flex-wrap justify-end gap-3">
      <button type="button" autoFocus className={ui.secondary} disabled={busy} onClick={onCancel}>Cancel</button>
      <button type="button" className={ui.danger} disabled={busy} onClick={onConfirm}>{busy ? "Applying…" : confirmLabel}</button>
    </div>
  </dialog>;
}
