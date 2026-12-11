"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ConfirmDialog } from "@/features/blog/components/ConfirmDialog";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { contrailUi as ui } from "@/features/platform/contrail-ui";

import type { MyReview } from "./types";

export function ReviewForm({ bookingId, review }: { bookingId: string; review: MyReview | null }) {
  const router = useRouter();
  const [rating, setRating] = useState(review?.rating ?? 5);
  const [comment, setComment] = useState(review?.comment ?? "");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
      setMessage(done);
      setConfirming(false);
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function save(event: React.FormEvent) {
    event.preventDefault();
    const body = { rating, comment };
    run(
      () =>
        review
          ? api(`/reviews/${review.id}`, { method: "PATCH", body })
          : api(`/hotel-bookings/${bookingId}/review`, { method: "POST", body }),
      "Your review was saved.",
    );
  }

  function remove() {
    run(async () => {
      await api(`/reviews/${review!.id}`, { method: "DELETE" });
      setRating(5);
      setComment("");
    }, "Your review was deleted.");
  }

  return (
    <form onSubmit={save} className={`${ui.card} flex flex-col gap-3`}>
      <h2 className={ui.subtitle}>{review ? "Your review" : "Review your stay"}</h2>

      {review?.isHidden && <p className={ui.error}>A moderator hid this review from the public.</p>}
      {review?.moderatorReply && <p className={ui.muted}>Hotel reply: {review.moderatorReply}</p>}

      <label className={ui.label}>
        Rating
        <select className={ui.input} value={rating} onChange={(e) => setRating(Number(e.target.value))}>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>{n} out of 5</option>
          ))}
        </select>
      </label>

      <label className={ui.label}>
        Comment (optional, up to 1000 characters)
        <textarea
          className={ui.input}
          rows={4}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>

      {error && !confirming && <p role="alert" className={ui.error}>{error}</p>}
      {message && <p role="status" className={ui.success}>{message}</p>}

      <div className="flex gap-2">
        <button type="submit" className={ui.button} disabled={busy}>
          {review ? "Save changes" : "Submit review"}
        </button>
        {review && (
          <button type="button" className={ui.danger} disabled={busy} onClick={() => setConfirming(true)}>
            Delete review
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        title="Delete your review?"
        message="This cannot be undone."
        confirmLabel="Delete"
        busy={busy}
        error={error}
        onConfirm={remove}
        onCancel={() => setConfirming(false)}
      />
    </form>
  );
}