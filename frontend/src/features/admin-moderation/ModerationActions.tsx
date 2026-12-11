"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { refreshModeratedContent } from "./actions";
import { contentPath, resolutionResults } from "./format";
import type { ContentType, Resolution } from "./types";
import { ui } from "./ui";

const confirmation = {
  dismiss: {
    title: "Dismiss this report?",
    label: "Dismiss report",
    description: "The report will close and the content will stay visible to its current audience.",
  },
  hide: {
    title: "Hide this content?",
    label: "Hide content",
    description: "The content will be hidden and its open reports will be resolved.",
  },
  delete: {
    title: "Permanently delete this content?",
    label: "Delete permanently",
    description: "The content will be deleted and its open reports will be resolved. This action is permanent.",
  },
} satisfies Record<Resolution, { title: string; label: string; description: string }>;

export function ModerationActions({
  reportId,
  contentType,
  contentId,
  hidden = false,
}: {
  reportId?: string;
  contentType: ContentType;
  contentId: string;
  hidden?: boolean;
}) {
  const router = useRouter();
  const [action, setAction] = useState<Resolution | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (action && element && !element.open) element.showModal();
    if (!action && element?.open) element.close();
  }, [action]);

  function choose(next: Resolution) {
    setError("");
    setNotice("");
    setAction(next);
  }

  async function confirm() {
    if (!action || busy) return;
    const resolution = action;
    setBusy(true);
    setError("");

    try {
      if (reportId) {
        await api(`/admin/reports/${reportId}`, {
          method: "PATCH",
          body: { resolution },
        });
      } else {
        const path = contentPath(contentType, contentId);
        await api(resolution === "hide" ? `${path}/hide` : path, {
          method: resolution === "hide" ? "PATCH" : "DELETE",
        });
      }
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
      return;
    }

    setAction(null);
    let cacheWarning = false;

    if (resolution !== "dismiss") {
      try {
        await refreshModeratedContent();
      } catch {
        cacheWarning = true;
      }
    }

    const result = resolutionResults[resolution];
    setNotice(cacheWarning ? `${result.message} Public pages may take longer to refresh.` : result.message);

    if (reportId || resolution === "delete") {
      const query = new URLSearchParams({ done: resolution });
      if (reportId) query.set("status", result.status);
      if (cacheWarning) query.set("cache", "pending");
      router.replace(`/admin/reports?${query}`);
    }

    router.refresh();
    setBusy(false);
  }

  const selected = action ? confirmation[action] : null;

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {reportId && (
          <button type="button" disabled={busy} className={ui.secondary} onClick={() => choose("dismiss")}>
            Dismiss report
          </button>
        )}
        {!hidden && (
          <button type="button" disabled={busy} className={ui.secondary} onClick={() => choose("hide")}>
            Hide content
          </button>
        )}
        <button type="button" disabled={busy} className={ui.danger} onClick={() => choose("delete")}>
          Delete content
        </button>
      </div>
      {notice && <p role="status" className={ui.success}>{notice}</p>}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="panel m-auto w-[calc(100%-2rem)] max-w-lg p-6 text-navy backdrop:bg-navy/50"
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) setAction(null);
        }}
      >
        <div className="space-y-4">
          <h2 id={titleId} className={ui.subtitle}>{selected?.title}</h2>
          <p>{selected?.description}</p>
          <p className={`${ui.muted} break-all`}>{contentType} · {contentId}</p>
          {error && <p role="alert" className={ui.error}>{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" autoFocus className={ui.secondary} disabled={busy} onClick={() => setAction(null)}>
              Cancel
            </button>
            <button
              type="button"
              className={action === "delete" ? ui.danger : ui.button}
              disabled={busy || !action}
              onClick={confirm}
            >
              {busy ? "Saving…" : selected?.label}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}