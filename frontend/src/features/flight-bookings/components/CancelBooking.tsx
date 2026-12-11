"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { money } from "../format";
import type { CancellationPreview, FlightBookingDetail } from "../types";
import { ui } from "../ui";
import { ConfirmDialog } from "./parts";

/**
 * FLT-26: shows the refund the airline's tiers give right now
 * (GET .../cancellation-preview), asks to confirm (GEN-03), then cancels
 * (POST .../cancel). The backend recomputes the refund at the moment of
 * cancelling and refuses once the flight has departed.
 */
export function CancelBooking({ bookingId }: { bookingId: string }) {
  const router = useRouter();
  const [preview, setPreview] = useState<CancellationPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const path = `/flight-bookings/${encodeURIComponent(bookingId)}`;

  async function open() {
    setLoading(true);
    setError(null);
    try {
      setPreview(await api<CancellationPreview>(`${path}/cancellation-preview`));
      setDialogError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }

  async function cancel() {
    setBusy(true);
    setDialogError(null);
    try {
      await api<FlightBookingDetail>(`${path}/cancel`, { method: "POST" });
      setPreview(null);
      router.refresh();
    } catch (cause) {
      setDialogError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const message = preview
    ? preview.refundAmount > 0
      ? `You will get ${money(preview.refundAmount, preview.currency)} back (${preview.refundPercentage}% of the ${money(preview.totalPaid, preview.currency)} paid), to the card you paid with. All seats on the booking are released. This cannot be undone.`
      : `No refund applies this close to departure: the ${money(preview.totalPaid, preview.currency)} paid is kept by the airline. All seats on the booking are released. This cannot be undone.`
    : "";

  return (
    <section className="panel space-y-4 p-5" aria-labelledby="cancel-title">
      <h2 id="cancel-title" className={ui.subtitle}>
        Cancel this booking
      </h2>
      <p className={ui.muted}>See what the airline refunds before you decide. Nothing is cancelled until you confirm.</p>
      {error && <p role="alert" className={ui.error}>{error}</p>}
      <button type="button" className={ui.secondary} onClick={open} disabled={loading}>
        {loading ? "Checking the refund…" : "See refund and cancel"}
      </button>
      <ConfirmDialog
        open={preview !== null}
        title="Cancel the whole booking?"
        message={message}
        confirmLabel="Cancel booking"
        busy={busy}
        error={dialogError}
        onConfirm={cancel}
        onCancel={() => setPreview(null)}
      />
    </section>
  );
}
