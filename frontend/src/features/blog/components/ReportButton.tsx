"use client";

import { useEffect, useId, useRef, useState } from "react";

import { blogApi } from "../api/client";
import { ApiError, errorMessage } from "../api/errors";
import { LIMITS, type ReportContentType } from "../types";
import { ui } from "../ui";

/**
 * GEN-09: report a post or comment with a reason, at most once per item.
 * Shown only to logged-in users who are not the author.
 */
export function ReportButton({
  contentType,
  contentId,
}: {
  contentType: ReportContentType;
  contentId: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const reasonId = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const trimmed = reason.trim();
  const fieldError = !trimmed
    ? "Please tell us why you are reporting this."
    : trimmed.length > LIMITS.reportReason
      ? `At most ${LIMITS.reportReason} characters.`
      : null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (fieldError) return;
    setBusy(true);
    setError(null);
    try {
      await blogApi.report(contentType, contentId, trimmed);
      setDone(true);
      setOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // Already reported: that is the outcome the user wanted.
        setDone(true);
        setOpen(false);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <span className={ui.muted} role="status">
        Reported. Thank you.
      </span>
    );
  }

  const label = contentType === "post" ? "post" : "comment";

  return (
    <>
      <button
        type="button"
        className={ui.buttonLink}
        onClick={() => setOpen(true)}
      >
        Report
      </button>
      <dialog
        ref={dialogRef}
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) setOpen(false);
        }}
        className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-lg p-0 shadow-xl backdrop:bg-black/40"
        aria-labelledby={`${reasonId}-title`}
      >
        <form
          onSubmit={submit}
          noValidate
          className="flex flex-col gap-4 bg-white p-5 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
        >
          <h2 id={`${reasonId}-title`} className={ui.h2}>
            Report this {label}
          </h2>
          <div>
            <label htmlFor={reasonId} className={ui.label}>
              Reason
            </label>
            <textarea
              id={reasonId}
              className={ui.input}
              rows={4}
              value={reason}
              maxLength={LIMITS.reportReason}
              onChange={(event) => setReason(event.target.value)}
              onBlur={() => setTouched(true)}
              aria-invalid={touched && !!fieldError}
              aria-describedby={`${reasonId}-hint`}
              placeholder="e.g. spam, offensive language, misleading information"
            />
            <p id={`${reasonId}-hint`} className={touched && fieldError ? ui.fieldError : ui.muted}>
              {touched && fieldError
                ? fieldError
                : `${trimmed.length}/${LIMITS.reportReason}`}
            </p>
          </div>
          {error && (
            <p role="alert" className={ui.alertError}>
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className={ui.buttonSecondary}
              onClick={() => setOpen(false)}
              disabled={busy}
            >
              Cancel
            </button>
            <button type="submit" className={ui.button} disabled={busy}>
              {busy ? "Sending…" : "Send report"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
