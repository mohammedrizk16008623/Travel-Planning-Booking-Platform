"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ConfirmDialog } from "@/features/blog/components/ConfirmDialog";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { money } from "@/features/hotels/format";
import { contrailUi as ui } from "@/features/platform/contrail-ui";

import type { CancellationPreview } from "./types";

export function CancelBooking({ bookingId }: { bookingId: string }) {
  const router = useRouter();
  const [preview, setPreview] = useState<CancellationPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function openPreview() {
    setBusy(true);
    setError(null);
    try {
      setPreview(await api<CancellationPreview>(`/hotel-bookings/${bookingId}/cancellation-preview`));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function cancelBooking() {
    setBusy(true);
    setError(null);
    try {
      await api(`/hotel-bookings/${bookingId}/cancel`, { method: "POST" });
      setPreview(null);
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" className={ui.danger} onClick={openPreview} disabled={busy}>
        Cancel reservation
      </button>
      {error && !preview && <p role="alert" className={ui.error}>{error}</p>}
      <ConfirmDialog
        open={preview !== null}
        title="Cancel this reservation?"
        message={
          preview
            ? preview.refundAmount > 0
              ? `You will be refunded ${money(preview.refundAmount, preview.currency ?? "EGP")}, which is ${preview.refundPercentage}% of ${money(preview.totalPrice, preview.currency ?? "EGP")}. This cannot be undone.`
              : "Nothing is refunded this close to check-in. This cannot be undone."
            : ""
        }
        confirmLabel="Yes, cancel it"
        busy={busy}
        error={error}
        onConfirm={cancelBooking}
        onCancel={() => {
          setPreview(null);
          setError(null);
        }}
      />
    </div>
  );
}