"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { ui } from "@/features/platform/ui";
import type { ContentType, Resolution } from "./types";
import { refreshModeratedContent } from "./actions";

/** Reports and direct moderation use separate, authoritative backend operations. */
export function ModerationActions({ reportId, contentType, contentId, hidden = false }: {
  reportId?: string; contentType: ContentType; contentId: string; hidden?: boolean;
}) {
  const [action, setAction] = useState<Resolution | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (action && !dialog.current?.open) dialog.current?.showModal();
    if (!action && dialog.current?.open) dialog.current.close();
  }, [action]);

  async function confirm() {
    if (!action || busy) return;
    setBusy(true);
    setError("");
    try {
      if (reportId) {
        await api(`/admin/reports/${reportId}`, { method: "PATCH", body: { resolution: action } });
      } else {
        const path = `/admin/content/${contentType}/${contentId}`;
        await api(action === "hide" ? `${path}/hide` : path, { method: action === "hide" ? "PATCH" : "DELETE" });
      }
      if (action !== "dismiss") await refreshModeratedContent();
      setSuccess(action === "dismiss" ? "Report dismissed." : action === "hide" ? "Content hidden. Open reports about it are now resolved." : "Content deleted. Open reports about it are now resolved.");
      setAction(null);
      // Full navigation prevents retained pages from showing obsolete open reports.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/admin/reports?status=${action === "dismiss" ? "dismissed" : action === "hide" ? "hidden" : "deleted"}&done=${action}`);
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  return <>
    <div className="flex flex-wrap gap-2">
      {reportId && <button type="button" disabled={busy} className={ui.secondary} onClick={() => { setError(""); setAction("dismiss"); }}>Dismiss report</button>}
      {!hidden && <button type="button" disabled={busy} className={ui.secondary} onClick={() => { setError(""); setAction("hide"); }}>Hide content</button>}
      <button type="button" disabled={busy} className={ui.danger} onClick={() => { setError(""); setAction("delete"); }}>Delete content</button>
    </div>
    {success && <p role="status" className={ui.success}>{success} <Link href="/admin/reports" className="underline">Return to reports</Link></p>}
    <dialog ref={dialog} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); if (!busy) setAction(null); }} className="m-auto max-w-lg rounded-xl p-0 shadow-xl backdrop:bg-black/50">
      <div className={`${ui.card} space-y-4`}>
        <h2 id={titleId} className={ui.subtitle}>{action === "dismiss" ? "Dismiss this report?" : action === "hide" ? "Hide this content?" : "Permanently delete this content?"}</h2>
        <p>{action === "dismiss" ? "The report will be closed. The content will remain unchanged." : action === "hide" ? "This item will disappear from public views. All open reports about it will be resolved." : "The content and its related records will be removed. This cannot be undone. All open reports about it will be resolved."}</p>
        <p className={`${ui.muted} break-all`}>{contentType} · {contentId}</p>
        {error && <p role="alert" className={ui.error}>{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" autoFocus className={ui.secondary} disabled={busy} onClick={() => setAction(null)}>Cancel</button>
          <button type="button" className={action === "delete" ? ui.danger : ui.button} disabled={busy} onClick={confirm}>{busy ? "Saving…" : action === "dismiss" ? "Dismiss report" : action === "hide" ? "Hide content" : "Delete permanently"}</button>
        </div>
      </div>
    </dialog>
  </>;
}
